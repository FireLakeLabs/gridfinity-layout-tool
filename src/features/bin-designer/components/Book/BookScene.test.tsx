import { createRef } from 'react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import type * as CameraModule from '@/features/bin-designer/components/PreviewCanvas/previewCanvasCamera';
import { useBookViewStore } from '@/features/bin-designer/store/bookView';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { listBookBodies } from '@/shared/utils/bookBodies';
import { bookGroupMove, DEFAULT_BOOK_VIEW } from '@/shared/utils/bookMoves';
import type { BookMove } from '@/shared/utils/bookMoves';
import { resolveBookPlan } from '@/shared/utils/bookPlan';
import { planBookPlates } from '@/shared/utils/bookPlates';
import type * as FramingModule from './bookFraming';

// The scene is put together outside a Canvas, with its drawn pieces stood in
// for: what is under test is which bodies go under which transform, what
// lies under them, and what the camera is asked to fit.
const invalidate = vi.fn();
let frameCallbacks: Array<(state: unknown, delta: number) => void> = [];
vi.mock('@react-three/fiber', () => ({
  useThree: (selector?: (s: unknown) => unknown) => {
    const state = { invalidate };
    return selector ? selector(state) : state;
  },
  useFrame: (callback: (state: unknown, delta: number) => void) => {
    frameCallbacks.push(callback);
  },
}));
vi.mock('@react-three/drei', () => ({ OrbitControls: () => null }));
vi.mock('@/shared/components/preview/GradientBackground', () => ({
  GradientBackground: () => null,
}));
vi.mock('@/shared/components/preview/CameraRig', () => ({ CameraRig: () => null }));
vi.mock('@/shared/components/preview/FootprintGrid', () => ({
  FootprintGrid: ({ width, depth }: { width: number; depth: number }) => (
    <div data-testid="footprint-grid" data-cells={`${width}x${depth}`} />
  ),
}));
vi.mock(
  '@/features/bin-designer/components/PreviewCanvas/previewCanvasCamera',
  async (importOriginal) => ({
    ...(await importOriginal<typeof CameraModule>()),
    SceneLighting: () => null,
  })
);
vi.mock('@/shared/hooks/usePrefersReducedMotion', () => ({ usePrefersReducedMotion: () => false }));
vi.mock('../Workshop/WorkshopSceneBridges', () => ({ InvalidateBridge: () => null }));
vi.mock('./BookBeds', () => ({
  BookBeds: ({ layout }: { layout: { plates: readonly unknown[] } }) => (
    <div data-testid="book-beds" data-plates={layout.plates.length} />
  ),
}));
vi.mock('./BookBodyMesh', () => ({
  BookBodyMesh: ({ color }: { color: string }) => (
    <div data-testid="book-body" data-color={color} />
  ),
}));
vi.mock('./BookFrameBridge', () => ({
  BookFrameBridge: ({ fitKey, framing }: { fitKey: string; framing: { distance: number } }) => (
    <div data-testid="frame-bridge" data-fit-key={fitKey} data-distance={framing.distance} />
  ),
}));
const poseBookGroupMock = vi.fn();
vi.mock('./bookFraming', async (importOriginal) => ({
  ...(await importOriginal<typeof FramingModule>()),
  poseBookGroup: (...args: unknown[]) => poseBookGroupMock(...args),
}));

import { BookScene } from './BookScene';
import { BOOK_PREVIEW_COLORS } from './bookFraming';

const BED = { x: 270, y: 270 };
const plan = resolveBookPlan();
const layout = planBookPlates(plan, BED);

function renderScene(children?: ReactNode) {
  return render(
    <>
      <BookScene
        plan={plan}
        bed={BED}
        projection="perspective"
        controlsRef={createRef()}
        invalidateRef={createRef()}
        frameRef={createRef()}
      />
      {children}
    </>
  );
}

/** The move last put on each transform, in the order the scene mounts them. */
function posedMoves(): BookMove[] {
  const byGroup = new Map<unknown, BookMove>();
  for (const [group, move] of poseBookGroupMock.mock.calls as [unknown, BookMove][]) {
    byGroup.set(group, move);
  }
  return [...byGroup.values()];
}

function runFrame(delta: number): void {
  const callbacks = frameCallbacks;
  frameCallbacks = [];
  act(() => {
    for (const callback of callbacks) callback({}, delta);
  });
}

function fitKey(): string | null {
  return screen.getByTestId('frame-bridge').getAttribute('data-fit-key');
}

describe('BookScene', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    frameCallbacks = [];
    useDesignerStore.setState(useDesignerStore.getInitialState());
    useBookViewStore.setState({ view: DEFAULT_BOOK_VIEW });
  });

  it('draws every body once, each in the colour of its part of the book', () => {
    const { container } = renderScene();
    const bodies = listBookBodies(plan.structure);
    expect(screen.getAllByTestId('book-body')).toHaveLength(bodies.length);
    const groups = [...container.querySelectorAll('group')];
    expect(groups).toHaveLength(3);
    const drawn = groups.flatMap((group) =>
      [...group.querySelectorAll('[data-testid="book-body"]')].map((body) =>
        body.getAttribute('data-color')
      )
    );
    expect([...drawn].sort()).toEqual(bodies.map((body) => BOOK_PREVIEW_COLORS[body.role]).sort());
  });

  it('poses the base, the spine and the lid as the view asks', () => {
    renderScene();
    expect(posedMoves()).toEqual(
      (['base', 'spine', 'lid'] as const).map((group) =>
        bookGroupMove(plan, group, DEFAULT_BOOK_VIEW, layout, BED)
      )
    );
    expect(invalidate).toHaveBeenCalled();
  });

  it('stands the book on its grid, and lays it on the beds in the plate view', () => {
    renderScene();
    expect(screen.getByTestId('footprint-grid')).toHaveAttribute(
      'data-cells',
      `${plan.structure.columns}x${plan.structure.rows}`
    );
    expect(screen.queryByTestId('book-beds')).toBeNull();

    act(() => useBookViewStore.getState().setPose('plate'));
    expect(screen.getByTestId('book-beds')).toHaveAttribute(
      'data-plates',
      String(layout.plates.length)
    );
    expect(screen.queryByTestId('footprint-grid')).toBeNull();
  });

  it('swings the lid shut over several frames instead of cutting to it', () => {
    renderScene();
    const open = bookGroupMove(plan, 'lid', DEFAULT_BOOK_VIEW, layout, BED);
    const shut = bookGroupMove(plan, 'lid', { pose: 'closed', openDeg: 0 }, layout, BED);

    act(() => useBookViewStore.getState().setPose('closed'));
    expect(posedMoves()[2]).toEqual(open);

    runFrame(1 / 60);
    const partWay = posedMoves()[2];
    expect(partWay).not.toEqual(open);
    expect(partWay).not.toEqual(shut);

    for (let frame = 0; frame < 300; frame++) runFrame(1 / 60);
    expect(posedMoves()[2].r).toEqual(shut.r);
    expect(posedMoves()[2].t).toEqual(shut.t);
  });

  it('asks the camera to refit for a new pose, and not for a new lid angle', () => {
    renderScene();
    const before = fitKey();
    act(() => useBookViewStore.getState().setOpenDeg(45));
    expect(fitKey()).toBe(before);
    act(() => useBookViewStore.getState().setPose('exploded'));
    expect(fitKey()).not.toBe(before);
  });

  it('frames where the lid is going, so the camera does not chase the swing', () => {
    renderScene();
    const distance = (): number =>
      Number(screen.getByTestId('frame-bridge').getAttribute('data-distance'));
    const open = distance();
    act(() => useBookViewStore.getState().setPose('closed'));
    const closed = distance();
    expect(closed).toBeLessThan(open);
    runFrame(1 / 60);
    expect(distance()).toBe(closed);
  });
});
