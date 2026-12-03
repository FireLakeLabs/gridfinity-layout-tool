/**
 * Where each rigid group of a book box stands in a view: closed, open,
 * lifted apart, or laid out on the print plates.
 *
 * The base's bodies are meshed in the assembled frame and the lid's and
 * spine's in the hinge frame (both described in `bookPlan.ts`), which is how
 * they are built and printed. A move carries a group from that frame into the
 * view. The preview and the exporter apply moves to meshes; `bookBox.ts`
 * applies the same moves to solids, and a kernel test holds the two together.
 */

import type { BookPieceId, BookRigidGroup } from '@/shared/types/book';
import type { BookPlan } from '@/shared/utils/bookPlan';
import type { BookBedSize, BookPlacement, BookPlateLayout } from './bookPlates';

type Vec3 = readonly [number, number, number];
type Mat3 = readonly [number, number, number, number, number, number, number, number, number];

/** A rigid move, p → R·p + t. `r` holds R's rows in order. */
export interface BookMove {
  readonly r: Mat3;
  readonly t: Vec3;
}

export type BookViewPose = 'closed' | 'open' | 'exploded' | 'plate';

export interface BookView {
  readonly pose: BookViewPose;
  /** How far the lid is swung from closed. Ignored when closed or on the plate. */
  readonly openDeg: number;
}

/** The lid lies flat behind the spine at half a turn; the leaves meet a little past it. */
export const BOOK_LID_MAX_OPEN_DEG = 180;
export const DEFAULT_BOOK_VIEW: BookView = { pose: 'open', openDeg: 110 };

/** Between two plates shown side by side. */
const PLATE_VIEW_GAP_MM = 30;
/** How far clear of the walls the lifted spine hangs. */
const EXPLODE_CLEARANCE_MM = 12;

export const BOOK_IDENTITY_MOVE: BookMove = { r: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] };

function rotate(r: Mat3, p: Vec3): Vec3 {
  return [
    r[0] * p[0] + r[1] * p[1] + r[2] * p[2],
    r[3] * p[0] + r[4] * p[1] + r[5] * p[2],
    r[6] * p[0] + r[7] * p[1] + r[8] * p[2],
  ];
}

export function applyBookMove(move: BookMove, p: Vec3): Vec3 {
  const turned = rotate(move.r, p);
  return [turned[0] + move.t[0], turned[1] + move.t[1], turned[2] + move.t[2]];
}

/** `first`, then `then`. */
export function composeBookMoves(first: BookMove, then: BookMove): BookMove {
  const a = then.r;
  const b = first.r;
  const r: Mat3 = [
    a[0] * b[0] + a[1] * b[3] + a[2] * b[6],
    a[0] * b[1] + a[1] * b[4] + a[2] * b[7],
    a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
    a[3] * b[0] + a[4] * b[3] + a[5] * b[6],
    a[3] * b[1] + a[4] * b[4] + a[5] * b[7],
    a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
    a[6] * b[0] + a[7] * b[3] + a[8] * b[6],
    a[6] * b[1] + a[7] * b[4] + a[8] * b[7],
    a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
  ];
  return { r, t: applyBookMove(then, first.t) };
}

function shift(t: Vec3): BookMove {
  return { r: BOOK_IDENTITY_MOVE.r, t };
}

/** The spine from the hinge frame to where it stands in the book. */
export function spineInBookMove(plan: BookPlan): BookMove {
  // Half a turn about the X-Z diagonal: X and Z swap, Y reverses.
  return { r: [0, 0, 1, 0, -1, 0, 1, 0, 0], t: [plan.spine.outerX, 0, plan.hinge.axisZ] };
}

/** The lid from the hinge frame to the book, `openDeg` from closed. It prints at 90. */
export function lidInBookMove(plan: BookPlan, openDeg = 0): BookMove {
  const { axisX, axisZ } = plan.hinge;
  // Turned over about X, then set down with its outer face on top.
  const closed: BookMove = { r: [1, 0, 0, 0, -1, 0, 0, 0, -1], t: [axisX, 0, plan.z.top] };
  if (openDeg === 0) return closed;
  // Opening lifts the fore-edge, which is a negative turn about +Y.
  const angle = (-openDeg * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const swing: Mat3 = [cos, 0, sin, 0, 1, 0, -sin, 0, cos];
  const pivot: Vec3 = [axisX, 0, axisZ];
  const back = rotate(swing, [-pivot[0], -pivot[1], -pivot[2]]);
  return composeBookMoves(closed, {
    r: swing,
    t: [back[0] + pivot[0], back[1] + pivot[1], back[2] + pivot[2]],
  });
}

/** A piece from its printed frame to its place on a plate. */
export function bookPlacementMove(placement: BookPlacement): BookMove {
  return {
    r: placement.quarterTurns === 0 ? BOOK_IDENTITY_MOVE.r : [0, -1, 0, 1, 0, 0, 0, 0, 1],
    t: [placement.x, placement.y, 0],
  };
}

/** Each plate's centre along X when the plates are shown side by side. */
export function bookPlateCentres(layout: BookPlateLayout, bed: BookBedSize): readonly number[] {
  const pitch = bed.x + PLATE_VIEW_GAP_MM;
  const count = layout.plates.length;
  return layout.plates.map((_, index) => (index - (count - 1) / 2) * pitch);
}

export function bookExplodeLiftMm(plan: BookPlan): number {
  return plan.z.wallTop - plan.spine.bottomZ + EXPLODE_CLEARANCE_MM;
}

const PIECE_OF: { readonly [G in BookRigidGroup]: BookPieceId } = {
  base: 'base',
  spine: 'lidAndSpine',
  lid: 'lidAndSpine',
};

function plateMove(
  group: BookRigidGroup,
  layout: BookPlateLayout,
  bed: BookBedSize
): BookMove | undefined {
  const centres = bookPlateCentres(layout, bed);
  for (const [index, plate] of layout.plates.entries()) {
    const placement = plate.placements.find((p) => p.piece === PIECE_OF[group]);
    if (placement) {
      return composeBookMoves(bookPlacementMove(placement), shift([centres[index], 0, 0]));
    }
  }
  return undefined;
}

export function bookGroupMove(
  plan: BookPlan,
  group: BookRigidGroup,
  view: BookView,
  layout: BookPlateLayout,
  bed: BookBedSize
): BookMove {
  if (view.pose === 'plate') return plateMove(group, layout, bed) ?? BOOK_IDENTITY_MOVE;
  if (group === 'base') return BOOK_IDENTITY_MOVE;
  const openDeg =
    view.pose === 'closed' ? 0 : Math.min(BOOK_LID_MAX_OPEN_DEG, Math.max(0, view.openDeg));
  const inBook = group === 'spine' ? spineInBookMove(plan) : lidInBookMove(plan, openDeg);
  if (view.pose !== 'exploded') return inBook;
  return composeBookMoves(inBook, shift([0, 0, bookExplodeLiftMm(plan)]));
}
