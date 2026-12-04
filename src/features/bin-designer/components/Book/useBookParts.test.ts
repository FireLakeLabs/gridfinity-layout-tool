// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import type { GenerationResult } from '@/features/bin-designer/types';
import { listBookBodies } from '@/shared/utils/bookBodies';
import { resolveBookPlan } from '@/shared/utils/bookPlan';
import type { BookPlan } from '@/shared/utils/bookPlan';
import { buildBookProxyMesh } from '@/shared/utils/bookProxy';
import { bookGeometryKey } from '@/shared/utils/bookGeometryKey';
import { chooseBookParts, useBookParts } from './useBookParts';

function workerMesh(plan: BookPlan): GenerationResult {
  return {
    ...buildBookProxyMesh(plan),
    bookGeometryKey: bookGeometryKey(plan.structure),
    edgeVertices: null,
    error: null,
    timingMs: 1,
  };
}

function land(mesh: GenerationResult, isDraft: boolean = false): void {
  act(() => {
    useDesignerStore.setState((state) => ({
      generation: { ...state.generation, status: 'complete', isDraft, mesh },
    }));
  });
}

describe('useBookParts', () => {
  const plan = resolveBookPlan();
  const bodyCount = listBookBodies(plan.structure).length;

  beforeEach(() => {
    useDesignerStore.setState(useDesignerStore.getInitialState());
  });

  it('draws boxes until the worker answers', () => {
    const { result } = renderHook(() => useBookParts(plan));
    expect(result.current.exact).toBe(false);
    expect(result.current.parts).toHaveLength(bodyCount);
  });

  it('takes the finished mesh of this book', () => {
    const { result } = renderHook(() => useBookParts(plan));
    land(workerMesh(plan));
    expect(result.current.exact).toBe(true);
    expect(result.current.parts).toHaveLength(bodyCount);
  });

  it('keeps the boxes while only a draft has landed', () => {
    const { result } = renderHook(() => useBookParts(plan));
    land(workerMesh(plan), true);
    expect(result.current.exact).toBe(false);
  });

  it('keeps the boxes when the finished mesh is the book of another size', () => {
    const { result } = renderHook(() => useBookParts(plan));
    land(workerMesh(resolveBookPlan({ columns: 3, rows: 3, heightUnits: 4 })));
    expect(result.current.exact).toBe(false);
    expect(result.current.parts).toHaveLength(bodyCount);
  });

  it('keeps the boxes when the mesh left in the store is not a book', () => {
    const { result } = renderHook(() => useBookParts(plan));
    land({ ...workerMesh(plan), faceGroups: [{ start: 0, count: 3, tag: 1 }] });
    expect(result.current.exact).toBe(false);
  });

  it('goes back to boxes as soon as the size changes under a finished mesh', () => {
    const { result, rerender } = renderHook(({ shown }) => useBookParts(shown), {
      initialProps: { shown: plan },
    });
    land(workerMesh(plan));
    expect(result.current.exact).toBe(true);
    rerender({ shown: resolveBookPlan({ columns: 2, rows: 3, heightUnits: 6 }) });
    expect(result.current.exact).toBe(false);
  });
});

describe('chooseBookParts', () => {
  it('falls back to the boxes when nothing has finished', () => {
    const proxy = chooseBookParts([], null);
    expect(proxy).toEqual({ parts: [], exact: false });
  });
});
