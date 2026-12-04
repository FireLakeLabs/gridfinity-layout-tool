// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useToastStore } from '@/core/store/toast';
import { useDesignerStore } from '@/features/bin-designer/store';
import type { GenerationResult } from '@/features/bin-designer/types';
import { FORMAT_MIME_TYPES } from '@/shared/generation/exportUtils';
import type { BookItemStructure } from '@/shared/types/book';
import { listBookBodies } from '@/shared/utils/bookBodies';
import { resolveBookPlan } from '@/shared/utils/bookPlan';
import { planBookPlates } from '@/shared/utils/bookPlates';
import { bookGeometryKey } from '@/shared/utils/bookGeometryKey';
import { buildBookProxyMesh } from '@/shared/utils/bookProxy';

const deliverExportMock = vi.fn();
vi.mock('@/shared/exportDestination/deliverExport', () => ({
  deliverExport: (...args: unknown[]) => deliverExportMock(...args),
}));
vi.mock('@/shared/exportDestination/exportFolder', () => ({ primeExportFolder: vi.fn() }));

const exportBookMeshMock = vi.fn();
const exportItemMock = vi.fn();
const acquireMock = vi.fn();
const releaseMock = vi.fn();
vi.mock('@/shared/generation/bridge', () => ({
  getActiveBridge: () => null,
  getActiveKernel: () => 'occt-wasm',
  bridgeManager: {
    acquire: (...args: unknown[]) => acquireMock(...args),
    release: (...args: unknown[]) => releaseMock(...args),
  },
  workerPoolManager: { get: () => null, release: () => {} },
}));

import { useBookExport, waitForBookParts } from './useBookExport';

const U1_BED = { x: 270, y: 270 };
const SMALL_BED = { x: 180, y: 180 };

function openBook(): BookItemStructure {
  useDesignerStore.getState().newDesign('book');
  const { structure } = useDesignerStore.getState();
  if (structure?.kind !== 'book') throw new Error('The designer did not open a book');
  return structure;
}

function workerMesh(structure: BookItemStructure): GenerationResult {
  return {
    ...buildBookProxyMesh(resolveBookPlan(structure)),
    bookGeometryKey: bookGeometryKey(structure),
    edgeVertices: null,
    error: null,
    timingMs: 1,
  };
}

function setGeneration(patch: Partial<ReturnType<typeof useDesignerStore.getState>['generation']>) {
  act(() => {
    useDesignerStore.setState((state) => ({ generation: { ...state.generation, ...patch } }));
  });
}

function finish(structure: BookItemStructure): void {
  setGeneration({ status: 'complete', isDraft: false, mesh: workerMesh(structure) });
}

describe('waitForBookParts', () => {
  beforeEach(() => {
    useDesignerStore.setState(useDesignerStore.getInitialState());
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('hands over the finished mesh the store already holds', async () => {
    const structure = openBook();
    finish(structure);
    const parts = await waitForBookParts(structure);
    expect(parts).toHaveLength(listBookBodies(structure).length);
  });

  it('waits for the build in flight', async () => {
    const structure = openBook();
    setGeneration({ status: 'generating' });
    let settled = false;
    const waiting = waitForBookParts(structure).then((parts) => {
      settled = true;
      return parts;
    });
    await Promise.resolve();
    expect(settled).toBe(false);
    setGeneration({ status: 'complete', isDraft: true, mesh: workerMesh(structure) });
    await Promise.resolve();
    expect(settled).toBe(false);
    finish(structure);
    expect(await waiting).toHaveLength(listBookBodies(structure).length);
  });

  it('passes over a finished mesh left from the size before', async () => {
    const structure = openBook();
    const before: BookItemStructure = { ...structure, columns: structure.columns + 1 };
    finish(before);
    let settled = false;
    const waiting = waitForBookParts(structure).then((parts) => {
      settled = true;
      return parts;
    });
    await Promise.resolve();
    expect(settled).toBe(false);
    finish(structure);
    await expect(waiting).resolves.toHaveLength(listBookBodies(structure).length);
  });

  it('gives up when the book changes under it', async () => {
    const structure = openBook();
    const waiting = waitForBookParts(structure);
    act(() => useDesignerStore.getState().updateBook({ rows: structure.rows + 1 }));
    await expect(waiting).rejects.toThrow(/changed/);
  });

  it('gives up when the build fails', async () => {
    const structure = openBook();
    const waiting = waitForBookParts(structure);
    setGeneration({ status: 'error', mesh: { ...workerMesh(structure), error: 'Kernel fault' } });
    await expect(waiting).rejects.toThrow('Kernel fault');
  });

  it('gives up on a worker that never answers, and stops listening', async () => {
    vi.useFakeTimers();
    const structure = openBook();
    const waiting = waitForBookParts(structure, 5_000);
    const failed = expect(waiting).rejects.toThrow(/Timed out/);
    await vi.advanceTimersByTimeAsync(5_000);
    await failed;
    // A late mesh must not resolve a promise that has already been rejected.
    finish(structure);
    await expect(waiting).rejects.toThrow(/Timed out/);
  });
});

describe('useBookExport', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useDesignerStore.setState(useDesignerStore.getInitialState());
    useToastStore.setState({ toasts: [] });
    deliverExportMock.mockResolvedValue(true);
    exportItemMock.mockResolvedValue({
      data: new Uint8Array([1, 2, 3]).buffer,
      format: 'stl',
      fileName: 'book.zip',
    });
    exportBookMeshMock.mockResolvedValue({ data: new ArrayBuffer(8), fileName: 'book.3mf' });
    acquireMock.mockResolvedValue({
      exportItem: exportItemMock,
      exportBookMesh: exportBookMeshMock,
    });
  });

  it('writes one 3MF for a book whose pieces share a plate', async () => {
    const structure = openBook();
    expect(planBookPlates(resolveBookPlan(structure), U1_BED).plates).toHaveLength(1);
    finish(structure);
    const { result } = renderHook(() => useBookExport(U1_BED));
    await act(() => result.current.exportBook('3mf'));

    expect(deliverExportMock).toHaveBeenCalledTimes(1);
    const [blob, fileName] = deliverExportMock.mock.calls[0] as [Blob, string];
    expect(fileName).toMatch(/\.3mf$/);
    expect(blob.type).toBe(FORMAT_MIME_TYPES['3mf']);
    expect(blob.size).toBeGreaterThan(0);
    expect(exportBookMeshMock).toHaveBeenCalledWith({
      structure,
      bed: U1_BED,
      parts: expect.arrayContaining([
        expect.objectContaining({
          vertices: expect.any(Float32Array),
          indices: expect.any(Uint32Array),
        }),
      ]),
    });
    expect(releaseMock).toHaveBeenCalledTimes(1);
    expect(result.current.exporting).toBeNull();
  });

  it('zips the plates of a book that needs two', async () => {
    const structure = openBook();
    expect(planBookPlates(resolveBookPlan(structure), SMALL_BED).plates).toHaveLength(2);
    finish(structure);
    exportBookMeshMock.mockResolvedValueOnce({
      data: new ArrayBuffer(8),
      fileName: 'book_plates.zip',
    });
    const { result } = renderHook(() => useBookExport(SMALL_BED));
    await act(() => result.current.exportBook('3mf'));

    const [blob, fileName] = deliverExportMock.mock.calls[0] as [Blob, string];
    expect(fileName).toMatch(/_plates\.zip$/);
    expect(blob.type).toBe('application/zip');
  });

  it('says which format is being written while the mesh is awaited', async () => {
    const structure = openBook();
    setGeneration({ status: 'generating' });
    const { result } = renderHook(() => useBookExport(U1_BED));
    let exporting: Promise<void> = Promise.resolve();
    act(() => {
      exporting = result.current.exportBook('3mf');
    });
    expect(result.current.exporting).toBe('3mf');
    expect(deliverExportMock).not.toHaveBeenCalled();
    finish(structure);
    await act(() => exporting);
    expect(deliverExportMock).toHaveBeenCalledTimes(1);
    expect(result.current.exporting).toBeNull();
  });

  it('asks the worker for STL and STEP, and gives the bridge back', async () => {
    const structure = openBook();
    const { envelope } = useDesignerStore.getState();
    const { result } = renderHook(() => useBookExport(U1_BED));
    await act(() => result.current.exportBook('stl'));

    expect(exportItemMock).toHaveBeenCalledWith({ envelope, structure }, 'stl', {
      bookBed: U1_BED,
    });
    const [blob, fileName] = deliverExportMock.mock.calls[0] as [Blob, string];
    expect(fileName).toBe('book.zip');
    expect(blob.type).toBe('application/zip');
    expect(releaseMock).toHaveBeenCalledTimes(1);

    exportItemMock.mockResolvedValueOnce({ data: new ArrayBuffer(8), fileName: 'book.step' });
    await act(() => result.current.exportBook('step'));
    expect(exportItemMock).toHaveBeenLastCalledWith({ envelope, structure }, 'step', {
      bookBed: U1_BED,
    });
    expect((deliverExportMock.mock.calls[1] as [Blob, string])[0].type).toBe(
      FORMAT_MIME_TYPES.step
    );
    expect(releaseMock).toHaveBeenCalledTimes(2);
  });

  it('reports a failed export and still gives the bridge back', async () => {
    openBook();
    exportItemMock.mockRejectedValue(new Error('Worker crashed'));
    const { result } = renderHook(() => useBookExport(U1_BED));
    await act(() => result.current.exportBook('stl'));

    expect(deliverExportMock).not.toHaveBeenCalled();
    expect(releaseMock).toHaveBeenCalledTimes(1);
    expect(useToastStore.getState().toasts).toEqual([expect.objectContaining({ type: 'error' })]);
    expect(result.current.exporting).toBeNull();
  });

  it('does not hold a bridge it never got', async () => {
    openBook();
    acquireMock.mockRejectedValue(new Error('No worker'));
    const { result } = renderHook(() => useBookExport(U1_BED));
    await act(() => result.current.exportBook('stl'));

    expect(releaseMock).not.toHaveBeenCalled();
    expect(useToastStore.getState().toasts).toHaveLength(1);
  });

  it('leaves a bin alone', async () => {
    useDesignerStore.getState().newDesign('bin');
    const { result } = renderHook(() => useBookExport(U1_BED));
    await act(() => result.current.exportBook('3mf'));

    expect(deliverExportMock).not.toHaveBeenCalled();
    expect(acquireMock).not.toHaveBeenCalled();
  });
});
