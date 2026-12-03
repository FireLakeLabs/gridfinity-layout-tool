// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { err, ok, storageNotFound, storageUnavailable } from '@/core/result';
import { designId } from '@/core/types';
import { DEFAULT_BOOK_VIEW } from '@/shared/utils/bookMoves';
import { resolveBookPlan } from '@/shared/utils/bookPlan';
import { bookViewFramingBoxMm } from '@/shared/utils/bookView';
import { bookItemStructure } from '@/shared/items/book/descriptor';
import type { SavedDesign } from '../types';
import { useDesignerStore } from '../store';
import { useBookViewStore } from '../store/bookView';

const loadDesignMock = vi.fn();
const saveDesignMock = vi.fn();
const updateDesignThumbnailMock = vi.fn();
vi.mock('@/features/bin-designer/storage/DesignerStorage', () => ({
  loadDesign: (...args: unknown[]) => loadDesignMock(...args),
  saveDesign: (...args: unknown[]) => saveDesignMock(...args),
  updateDesignThumbnail: (...args: unknown[]) => updateDesignThumbnailMock(...args),
}));

const captureThumbnailMock = vi.fn();
vi.mock('../utils/thumbnail', () => ({
  captureThumbnailAtPreset: (...args: unknown[]) => captureThumbnailMock(...args),
}));

import { _resetDesignSaveGate, settleDesignSaves } from './designSaveGate';
import { useBookAutoSave } from './useBookAutoSave';

function savedRecord(id: string): SavedDesign {
  return {
    id: designId(id),
    name: 'Field notes',
    kind: 'book',
    thumbnail: 'data:image/webp;base64,existing',
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    exportFileNameConfig: null,
  };
}

function openBook(id: string): void {
  act(() => {
    useDesignerStore.getState().newDesign('book');
    useDesignerStore.getState().setCurrentDesignId(id);
    useDesignerStore.getState().setNeedsThumbnailUpdate(false);
  });
}

function finishGeneration(): void {
  act(() => {
    useDesignerStore.setState((state) => ({
      generation: { ...state.generation, status: 'complete', isDraft: false },
    }));
  });
}

describe('useBookAutoSave', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    _resetDesignSaveGate();
    useDesignerStore.setState(useDesignerStore.getInitialState());
    useBookViewStore.setState({ view: DEFAULT_BOOK_VIEW });
    loadDesignMock.mockImplementation((id: string) => Promise.resolve(ok(savedRecord(id))));
    saveDesignMock.mockImplementation((input: SavedDesign) => Promise.resolve(ok(input)));
    updateDesignThumbnailMock.mockResolvedValue(ok(savedRecord('b1')));
    captureThumbnailMock.mockReturnValue('data:image/webp;base64,captured');
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  it('does not save a book that was just opened', async () => {
    renderHook(() => useBookAutoSave());
    openBook('b1');
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(saveDesignMock).not.toHaveBeenCalled();
  });

  it('saves an edit once, after the debounce, over the stored record', async () => {
    renderHook(() => useBookAutoSave());
    openBook('b1');
    act(() => useDesignerStore.getState().updateBook({ columns: 3 }));
    act(() => useDesignerStore.getState().updateBook({ rows: 4 }));
    await act(() => vi.advanceTimersByTimeAsync(900));
    expect(saveDesignMock).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(200));

    expect(saveDesignMock).toHaveBeenCalledTimes(1);
    const { envelope, structure } = useDesignerStore.getState();
    expect(saveDesignMock).toHaveBeenCalledWith({
      ...savedRecord('b1'),
      kind: 'book',
      envelope,
      structure,
    });
    expect(structure).toEqual(bookItemStructure({ columns: 3, rows: 4 }));
  });

  it('writes a waiting edit to its own book when another design opens', async () => {
    renderHook(() => useBookAutoSave());
    openBook('b1');
    act(() => useDesignerStore.getState().updateBook({ heightUnits: 6 }));
    const edited = useDesignerStore.getState().structure;
    openBook('b2');
    await act(() => vi.advanceTimersByTimeAsync(0));

    expect(saveDesignMock).toHaveBeenCalledTimes(1);
    expect(saveDesignMock.mock.calls[0][0]).toMatchObject({ id: 'b1', structure: edited });
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(saveDesignMock).toHaveBeenCalledTimes(1);
  });

  it('writes a waiting edit when the designer closes', async () => {
    const { unmount } = renderHook(() => useBookAutoSave());
    openBook('b1');
    act(() => useDesignerStore.getState().updateBook({ columns: 4 }));
    unmount();
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(saveDesignMock).toHaveBeenCalledTimes(1);
  });

  it('holds a design switch until the edit is stored', async () => {
    renderHook(() => useBookAutoSave());
    openBook('b1');
    act(() => useDesignerStore.getState().updateBook({ columns: 4 }));
    let settled: boolean | undefined;
    await act(async () => {
      settled = await settleDesignSaves();
    });
    expect(settled).toBe(true);
    expect(saveDesignMock).toHaveBeenCalledTimes(1);
  });

  it('reports a save that storage refused, and tries it again', async () => {
    saveDesignMock.mockResolvedValue(err(storageUnavailable('indexedDB', new Error('full'))));
    renderHook(() => useBookAutoSave());
    openBook('b1');
    act(() => useDesignerStore.getState().updateBook({ columns: 4 }));
    let settled: boolean | undefined;
    await act(async () => {
      settled = await settleDesignSaves();
    });
    expect(settled).toBe(false);
    expect(saveDesignMock.mock.calls.length).toBeGreaterThan(1);
  });

  it('lets a switch go ahead when the open book was deleted', async () => {
    loadDesignMock.mockResolvedValue(err(storageNotFound('gone')));
    renderHook(() => useBookAutoSave());
    openBook('b1');
    act(() => useDesignerStore.getState().updateBook({ columns: 4 }));
    let settled: boolean | undefined;
    await act(async () => {
      settled = await settleDesignSaves();
    });
    expect(settled).toBe(true);
    expect(saveDesignMock).not.toHaveBeenCalled();
  });

  it('leaves a bin alone', async () => {
    renderHook(() => useBookAutoSave());
    act(() => {
      useDesignerStore.getState().newDesign();
      useDesignerStore.getState().setCurrentDesignId('bin1');
      useDesignerStore.getState().setParams({ width: 3 });
    });
    finishGeneration();
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(saveDesignMock).not.toHaveBeenCalled();
    expect(updateDesignThumbnailMock).not.toHaveBeenCalled();
  });

  describe('thumbnail', () => {
    it("takes a new book's first picture once its exact mesh is up", async () => {
      renderHook(() => useBookAutoSave());
      act(() => {
        useDesignerStore.getState().newDesign('book');
        useDesignerStore.getState().setCurrentDesignId('b1');
      });
      await act(() => vi.advanceTimersByTimeAsync(2000));
      expect(captureThumbnailMock).not.toHaveBeenCalled();

      finishGeneration();
      await act(() => vi.advanceTimersByTimeAsync(600));
      expect(updateDesignThumbnailMock).toHaveBeenCalledWith(
        'b1',
        'data:image/webp;base64,captured'
      );
      expect(useDesignerStore.getState().needsThumbnailUpdate).toBe(false);
    });

    it('does not retake the picture of a book that is only opened', async () => {
      renderHook(() => useBookAutoSave());
      openBook('b1');
      finishGeneration();
      await act(() => vi.advanceTimersByTimeAsync(2000));
      expect(captureThumbnailMock).not.toHaveBeenCalled();
    });

    it('retakes it after an edit, framed on the book as posed', async () => {
      renderHook(() => useBookAutoSave());
      openBook('b1');
      act(() => useDesignerStore.getState().updateBook({ heightUnits: 6 }));
      finishGeneration();
      await act(() => vi.advanceTimersByTimeAsync(600));

      const structure = bookItemStructure({ heightUnits: 6 });
      expect(captureThumbnailMock).toHaveBeenCalledWith({
        ...bookViewFramingBoxMm(resolveBookPlan(structure), DEFAULT_BOOK_VIEW, { x: 256, y: 256 }),
        gridUnitMm: 1,
        heightUnitMm: 1,
      });
      expect(updateDesignThumbnailMock).toHaveBeenCalledTimes(1);
    });

    it('waits while the plates are showing', async () => {
      renderHook(() => useBookAutoSave());
      openBook('b1');
      act(() => useBookViewStore.getState().setPose('plate'));
      act(() => useDesignerStore.getState().updateBook({ heightUnits: 6 }));
      finishGeneration();
      await act(() => vi.advanceTimersByTimeAsync(2000));
      expect(captureThumbnailMock).not.toHaveBeenCalled();

      act(() => useBookViewStore.getState().setPose('closed'));
      await act(() => vi.advanceTimersByTimeAsync(600));
      expect(captureThumbnailMock).toHaveBeenCalledTimes(1);
    });
  });
});
