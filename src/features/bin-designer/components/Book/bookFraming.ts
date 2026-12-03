import type { Object3D } from 'three';
import type { BookRigidGroup, BookBodyRole } from '@/shared/types/book';
import type { BookMove } from '@/shared/utils/bookMoves';
import type { BookBounds } from '@/shared/utils/bookView';

/** How much of the viewport the book fills, as the bin preview frames a bin. */
const FRAME_FILL = 0.65;
const MIN_RADIUS_MM = 10;

export const BOOK_RIGID_GROUPS: readonly BookRigidGroup[] = ['base', 'spine', 'lid'];

/** Cover cloth and paper, until a book carries colours of its own. */
const COVER_COLOR = '#3d5a80';
const PAPER_COLOR = '#e9e1cd';

export const BOOK_PREVIEW_COLORS: { readonly [R in BookBodyRole]: string } = {
  backCover: COVER_COLOR,
  pageBlock: PAPER_COLOR,
  frontCover: COVER_COLOR,
  lidPanel: PAPER_COLOR,
  spine: COVER_COLOR,
};

export interface BookFraming {
  readonly center: readonly [number, number, number];
  /** From the centre to the eye, for a camera of the given field of view. */
  readonly distance: number;
}

export function frameBookBounds(bounds: BookBounds, fovDeg: number): BookFraming {
  const { min, max } = bounds;
  const radius = Math.max(
    MIN_RADIUS_MM,
    Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2
  );
  const halfFovRad = (fovDeg / 2) * (Math.PI / 180);
  return {
    center: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
    distance: radius / Math.sin(halfFovRad) / FRAME_FILL,
  };
}

/** A second: the lid covers this many times what is left of its swing. */
const SWING_RATE = 12;
const SWING_SNAP_DEG = 0.25;
/**
 * A canvas drawn on demand reports its whole idle time as the next frame's
 * delta, which taken at face value would land the lid in one step.
 */
const SWING_MAX_STEP_S = 1 / 30;

/** The lid's next angle on its way to `targetDeg`, easing out. */
export function stepLidSwing(
  shownDeg: number,
  targetDeg: number,
  deltaSeconds: number,
  instant: boolean
): number {
  const gap = targetDeg - shownDeg;
  if (instant || Math.abs(gap) <= SWING_SNAP_DEG) return targetDeg;
  return shownDeg + gap * Math.min(deltaSeconds, SWING_MAX_STEP_S) * SWING_RATE;
}

/** Put `move` on a group whose matrix three does not compose for itself. */
export function poseBookGroup(group: Object3D, move: BookMove): void {
  const { r, t } = move;
  // prettier-ignore
  group.matrix.set(
    r[0], r[1], r[2], t[0],
    r[3], r[4], r[5], t[1],
    r[6], r[7], r[8], t[2],
    0, 0, 0, 1
  );
  // With matrixAutoUpdate off nothing else tells three the world matrix is stale.
  group.matrixWorldNeedsUpdate = true;
}
