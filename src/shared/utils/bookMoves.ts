/**
 * Where each printed piece of a book box stands in a view: closed, open,
 * pulled apart, or laid out on the print plates.
 *
 * Every body is meshed in the frame its piece prints in, which `bookPlan.ts`
 * describes. A move carries a piece from that frame into the view. The preview
 * and the exporter apply moves to meshes; `bookBox.ts` applies the same moves
 * to solids, and a kernel test holds the two together.
 */

import type { BookRigidGroup } from '@/shared/types/book';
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

/** At half a turn the spine and the lid lie flat beside the base, as an open book does. */
export const BOOK_LID_MAX_OPEN_DEG = 180;
export const DEFAULT_BOOK_VIEW: BookView = { pose: 'open', openDeg: 110 };

/** The lid swings alone until it stands in line with the spine. Past that the two lean back together. */
const LID_IN_LINE_DEG = 90;
/** Between two plates shown side by side. */
const PLATE_VIEW_GAP_MM = 30;
/** How far each joint is pulled open in the apart view. */
const EXPLODE_GAP_MM = 12;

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

/** How far the spine has leaned back from upright when the lid is `openDeg` from closed. */
export function bookSpineTiltDeg(openDeg: number): number {
  return Math.max(0, openDeg - LID_IN_LINE_DEG);
}

/** A turn about a line along Y through `pivot`. Opening is a negative turn: it lifts the fore-edge. */
function openingTurn(pivot: Vec3, deg: number): BookMove {
  const angle = (-deg * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const r: Mat3 = [cos, 0, sin, 0, 1, 0, -sin, 0, cos];
  const back = rotate(r, [-pivot[0], -pivot[1], -pivot[2]]);
  return { r, t: [back[0] + pivot[0], back[1] + pivot[1], back[2] + pivot[2]] };
}

function leanBack(plan: BookPlan, move: BookMove, tiltDeg: number): BookMove {
  if (tiltDeg === 0) return move;
  return composeBookMoves(move, openingTurn([plan.hinge.axisX, 0, plan.hinge.backAxisZ], tiltDeg));
}

/** The spine from its printed frame to where it stands with the lid `openDeg` from closed. */
export function spineInBookMove(plan: BookPlan, openDeg = 0): BookMove {
  // Half a turn about the X-Z diagonal: X and Z swap, Y reverses.
  const upright: BookMove = {
    r: [0, 0, 1, 0, -1, 0, 1, 0, 0],
    t: [plan.cover.xMin, 0, plan.hinge.frontAxisZ],
  };
  return leanBack(plan, upright, bookSpineTiltDeg(openDeg));
}

/** The lid from its printed frame to the book, `openDeg` from closed. */
export function lidInBookMove(plan: BookPlan, openDeg = 0): BookMove {
  const { axisX, frontAxisZ } = plan.hinge;
  const tiltDeg = bookSpineTiltDeg(openDeg);
  // Turned over about X, then set down with its outer face on top.
  const closed: BookMove = { r: [1, 0, 0, 0, -1, 0, 0, 0, -1], t: [axisX, 0, plan.z.top] };
  const swing = openDeg - tiltDeg;
  const swung =
    swing === 0 ? closed : composeBookMoves(closed, openingTurn([axisX, 0, frontAxisZ], swing));
  return leanBack(plan, swung, tiltDeg);
}

/** A piece from its printed frame to its place on a plate. */
export function bookPlacementMove(
  placement: Pick<BookPlacement, 'quarterTurns' | 'x' | 'y'>
): BookMove {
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

function plateMove(
  group: BookRigidGroup,
  layout: BookPlateLayout,
  bed: BookBedSize
): BookMove | undefined {
  const centres = bookPlateCentres(layout, bed);
  for (const [index, plate] of layout.plates.entries()) {
    const placement = plate.placements.find((p) => p.piece === group);
    if (placement) {
      return composeBookMoves(bookPlacementMove(placement), shift([centres[index], 0, 0]));
    }
  }
  return undefined;
}

/**
 * How far a piece is drawn out of place in the apart view. The spine comes
 * away from the base sideways, and the lid comes away from the spine along the
 * line the spine stands on.
 */
function explodeShift(group: BookRigidGroup, openDeg: number): Vec3 {
  if (group === 'base') return [0, 0, 0];
  if (group === 'spine') return [-EXPLODE_GAP_MM, 0, 0];
  const tilt = (bookSpineTiltDeg(openDeg) * Math.PI) / 180;
  return [-EXPLODE_GAP_MM * (1 + Math.sin(tilt)), 0, EXPLODE_GAP_MM * Math.cos(tilt)];
}

export function bookGroupMove(
  plan: BookPlan,
  group: BookRigidGroup,
  view: BookView,
  layout: BookPlateLayout,
  bed: BookBedSize
): BookMove {
  if (view.pose === 'plate') return plateMove(group, layout, bed) ?? BOOK_IDENTITY_MOVE;
  const openDeg =
    view.pose === 'closed' ? 0 : Math.min(BOOK_LID_MAX_OPEN_DEG, Math.max(0, view.openDeg));
  const inBook =
    group === 'base'
      ? BOOK_IDENTITY_MOVE
      : group === 'spine'
        ? spineInBookMove(plan, openDeg)
        : lidInBookMove(plan, openDeg);
  if (view.pose !== 'exploded') return inBook;
  return composeBookMoves(inBook, shift(explodeShift(group, openDeg)));
}
