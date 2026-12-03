/**
 * Where a book box's two printed pieces go on the bed.
 *
 * A plate is laid out about its own centre, because a slicer centres a plain
 * file's pieces on the bed as one group. A book too large for one plate gets
 * one plate per piece, and each plate is exported as its own file: a slicer
 * moves every piece in a plain file onto the first plate.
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

function arrange(slots: readonly Slot[], along: 'x' | 'y'): BookPlate {
  const width = (r: BookRect): number => r.xMax - r.xMin;
  const depth = (r: BookRect): number => r.yMax - r.yMin;
  const run = along === 'x' ? width : depth;
  const across = along === 'x' ? depth : width;
  const total =
    slots.reduce((sum, slot) => sum + run(slot.rect), 0) + (slots.length - 1) * BOOK_PLATE_GAP_MM;
  let cursor = -total / 2;
  const placements = slots.map((slot): BookPlacement => {
    const { rect } = slot;
    const start = cursor;
    cursor += run(rect) + BOOK_PLATE_GAP_MM;
    const centreX = -(rect.xMin + rect.xMax) / 2;
    const centreY = -(rect.yMin + rect.yMax) / 2;
    return {
      piece: slot.piece,
      quarterTurns: slot.quarterTurns,
      x: along === 'x' ? start - rect.xMin : centreX,
      y: along === 'y' ? start - rect.yMin : centreY,
    };
  });
  const widest = Math.max(...slots.map((slot) => across(slot.rect)));
  return {
    placements,
    sizeMm: along === 'x' ? { x: total, y: widest } : { x: widest, y: total },
  };
}

export function bookPlateFitsBed(plate: BookPlate, bed: BookBedSize): boolean {
  const usableX = bed.x - 2 * BOOK_PLATE_EDGE_MARGIN_MM;
  const usableY = bed.y - 2 * BOOK_PLATE_EDGE_MARGIN_MM;
  return plate.sizeMm.x <= usableX && plate.sizeMm.y <= usableY;
}

const TURNS = [0, 1] as const;

/**
 * One plate when both pieces fit together, turning as few as it takes, else a
 * plate each. The lid and spine come first on a shared plate.
 */
export function planBookPlates(plan: BookPlan, bed: BookBedSize): BookPlateLayout {
  const footprints = bookPrintFootprints(plan);
  const slot = (piece: BookPieceId, quarterTurns: 0 | 1): Slot => ({
    piece,
    quarterTurns,
    rect: turnBookRect(footprints[piece], quarterTurns),
  });

  const together: { readonly plate: BookPlate; readonly cost: number }[] = [];
  for (const lidTurns of TURNS) {
    for (const baseTurns of TURNS) {
      for (const along of ['x', 'y'] as const) {
        const plate = arrange([slot('lidAndSpine', lidTurns), slot('base', baseTurns)], along);
        if (bookPlateFitsBed(plate, bed)) {
          together.push({ plate, cost: 2 * (lidTurns + baseTurns) + (along === 'x' ? 0 : 1) });
        }
      }
    }
  }
  if (together.length > 0) {
    together.sort((a, b) => a.cost - b.cost);
    return { plates: [together[0].plate], fits: true };
  }

  let fits = true;
  const plates = (['lidAndSpine', 'base'] as const).map((piece) => {
    const upright = arrange([slot(piece, 0)], 'x');
    if (bookPlateFitsBed(upright, bed)) return upright;
    const turned = arrange([slot(piece, 1)], 'x');
    if (bookPlateFitsBed(turned, bed)) return turned;
    fits = false;
    return upright;
  });
  return { plates, fits };
}
