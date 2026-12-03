/**
 * Where a book box's three printed pieces go on the bed.
 *
 * A plate is laid out about its own centre, because a slicer centres a plain
 * file's pieces on the bed as one group. A book too large for one plate is
 * spread over as few as hold it, and each plate is exported as its own file: a
 * slicer moves every piece in a plain file onto the first plate.
 */

import type { BookPieceId } from '@/shared/types/book';
import { bookPrintFootprints } from '@/shared/utils/bookPlan';
import type { BookPlan, BookRect } from '@/shared/utils/bookPlan';

export const BOOK_PLATE_GAP_MM = 6;
/** Kept clear inside each bed edge, for a skirt or a brim. */
export const BOOK_PLATE_EDGE_MARGIN_MM = 5;

export interface BookBedSize {
  readonly x: number;
  readonly y: number;
}

export interface BookPlacement {
  readonly piece: BookPieceId;
  /** Counter-clockwise from above, about the piece's own origin. */
  readonly quarterTurns: 0 | 1;
  /** Where the piece's own origin lands, from the plate's centre. */
  readonly x: number;
  readonly y: number;
}

export interface BookPlate {
  readonly placements: readonly BookPlacement[];
  readonly sizeMm: { readonly x: number; readonly y: number };
}

export interface BookPlateLayout {
  readonly plates: readonly BookPlate[];
  /** False when a piece is larger than the bed however it is turned. */
  readonly fits: boolean;
}

interface Slot {
  readonly piece: BookPieceId;
  readonly quarterTurns: 0 | 1;
  /** The piece's footprint about its own origin, after turning. */
  readonly rect: BookRect;
}

/** A quarter turn carries (x, y) to (−y, x). */
export function turnBookRect(rect: BookRect, quarterTurns: 0 | 1): BookRect {
  if (quarterTurns === 0) return rect;
  return { xMin: -rect.yMax, xMax: -rect.yMin, yMin: rect.xMin, yMax: rect.xMax };
}

/** Pieces side by side along one axis, each centred across it. An item may be a run of its own. */
interface Run {
  readonly along: 'x' | 'y';
  readonly items: readonly (Slot | Run)[];
}

interface Size {
  readonly x: number;
  readonly y: number;
}

function isRun(item: Slot | Run): item is Run {
  return 'items' in item;
}

function measure(item: Slot | Run): Size {
  if (!isRun(item)) {
    return { x: item.rect.xMax - item.rect.xMin, y: item.rect.yMax - item.rect.yMin };
  }
  const sizes = item.items.map(measure);
  const gaps = (sizes.length - 1) * BOOK_PLATE_GAP_MM;
  const sum = (axis: 'x' | 'y'): number => sizes.reduce((total, size) => total + size[axis], 0);
  const widest = (axis: 'x' | 'y'): number => Math.max(...sizes.map((size) => size[axis]));
  return item.along === 'x'
    ? { x: sum('x') + gaps, y: widest('y') }
    : { x: widest('x'), y: sum('y') + gaps };
}

/** Places `item` with its low corner at (x, y). */
function place(item: Slot | Run, x: number, y: number, out: BookPlacement[]): void {
  if (!isRun(item)) {
    out.push({
      piece: item.piece,
      quarterTurns: item.quarterTurns,
      x: x - item.rect.xMin,
      y: y - item.rect.yMin,
    });
    return;
  }
  const whole = measure(item);
  let cursor = item.along === 'x' ? x : y;
  for (const child of item.items) {
    const size = measure(child);
    if (item.along === 'x') {
      place(child, cursor, y + (whole.y - size.y) / 2, out);
      cursor += size.x + BOOK_PLATE_GAP_MM;
    } else {
      place(child, x + (whole.x - size.x) / 2, cursor, out);
      cursor += size.y + BOOK_PLATE_GAP_MM;
    }
  }
}

function plateOf(run: Run): BookPlate {
  const sizeMm = measure(run);
  const placements: BookPlacement[] = [];
  place(run, -sizeMm.x / 2, -sizeMm.y / 2, placements);
  return { placements, sizeMm };
}

export function bookPlateFitsBed(plate: BookPlate, bed: BookBedSize): boolean {
  const usableX = bed.x - 2 * BOOK_PLATE_EDGE_MARGIN_MM;
  const usableY = bed.y - 2 * BOOK_PLATE_EDGE_MARGIN_MM;
  return plate.sizeMm.x <= usableX && plate.sizeMm.y <= usableY;
}

const PLATE_ORDER: readonly BookPieceId[] = ['base', 'spine', 'lid'];
/**
 * What a layout costs. Turning a cover is dearest: a slicer lays the first
 * layer's lines one way across the bed, and a cover turned against the other
 * shows them running the other way.
 */
const TURN_COST: { readonly [P in BookPieceId]: number } = { base: 4, spine: 2, lid: 4 };
const STACKED_COST = 1;

interface Candidate {
  readonly plate: BookPlate;
  readonly cost: number;
}

/** Every way to lay these slots out on one plate: in a row, in a column, or two abreast with the third across them. */
function layouts(slots: readonly Slot[]): readonly { readonly run: Run; readonly cost: number }[] {
  const found: { run: Run; cost: number }[] = [
    { run: { along: 'x', items: slots }, cost: 0 },
    { run: { along: 'y', items: slots }, cost: STACKED_COST },
  ];
  if (slots.length < 3) return found;
  for (const odd of slots) {
    const pair = slots.filter((slot) => slot !== odd);
    found.push(
      { run: { along: 'y', items: [{ along: 'x', items: pair }, odd] }, cost: STACKED_COST },
      { run: { along: 'x', items: [{ along: 'y', items: pair }, odd] }, cost: 2 * STACKED_COST }
    );
  }
  return found;
}

/** The cheapest plate that holds all of `pieces` and fits the bed. */
function bestPlate(
  pieces: readonly BookPieceId[],
  footprints: { readonly [P in BookPieceId]: BookRect },
  bed: BookBedSize
): Candidate | undefined {
  let best: Candidate | undefined;
  const turnSets = 1 << pieces.length;
  for (let mask = 0; mask < turnSets; mask++) {
    let turnCost = 0;
    const slots = pieces.map((piece, index): Slot => {
      const quarterTurns = mask & (1 << index) ? 1 : 0;
      turnCost += quarterTurns * TURN_COST[piece];
      return { piece, quarterTurns, rect: turnBookRect(footprints[piece], quarterTurns) };
    });
    for (const { run, cost } of layouts(slots)) {
      const total = turnCost + cost;
      if (best && best.cost <= total) continue;
      const plate = plateOf(run);
      if (bookPlateFitsBed(plate, bed)) best = { plate, cost: total };
    }
  }
  return best;
}

/** The ways to share three pieces out over plates, fewest plates first. */
const SPLITS: readonly (readonly (readonly BookPieceId[])[])[] = [
  [PLATE_ORDER],
  [['base'], ['spine', 'lid']],
  [['base', 'spine'], ['lid']],
  [['base', 'lid'], ['spine']],
  [['base'], ['spine'], ['lid']],
];

/**
 * As few plates as hold the book, and on each the layout that turns the
 * fewest pieces. A piece larger than the bed gets a plate to itself, upright.
 */
export function planBookPlates(plan: BookPlan, bed: BookBedSize): BookPlateLayout {
  const footprints = bookPrintFootprints(plan);
  let best: { readonly plates: readonly BookPlate[]; readonly cost: number } | undefined;
  for (const split of SPLITS) {
    if (best && best.plates.length < split.length) break;
    const found = split.map((pieces) => bestPlate(pieces, footprints, bed));
    if (found.some((candidate) => !candidate)) continue;
    const candidates = found as readonly Candidate[];
    const cost = candidates.reduce((sum, candidate) => sum + candidate.cost, 0);
    if (!best || cost < best.cost) {
      best = { plates: candidates.map((candidate) => candidate.plate), cost };
    }
  }
  if (best) return { plates: best.plates, fits: true };
  return {
    plates: PLATE_ORDER.map(
      (piece) =>
        bestPlate([piece], footprints, bed)?.plate ??
        plateOf({ along: 'x', items: [{ piece, quarterTurns: 0, rect: footprints[piece] }] })
    ),
    fits: false,
  };
}
