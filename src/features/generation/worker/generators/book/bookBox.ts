/**
 * A whole book box as the two pieces it prints as, and the moves that carry
 * those pieces from their printed poses into the closed or open book.
 */

import { clone, rotate, translate, unwrap, withScope } from 'brepjs';
import type { Shape3D } from 'brepjs';
import { bookPrintFootprints } from '@/shared/utils/bookPlan';
import type { BookPlan } from '@/shared/utils/bookPlan';
import type { ThreeMFPiece } from '../../../export/threemfMultiPart';
import { buildBookBase } from './bookBase';
import { buildBookLid, buildBookSpine } from './bookLid';
import { disposeBookPieces, meshBookPieces } from './bookMesh';
import type { BookPiece } from './bookTypes';

/** Between the two pieces on the plate. */
const PLATE_GAP_MM = 6;

export interface BookBox {
  /** In the assembled frame, which is also how it prints. */
  readonly base: BookPiece;
  /** In the hinge frame. One piece, so a slicer cannot part the hinge's halves. */
  readonly lidAndSpine: BookPiece;
}

export const BOOK_BODY = {
  backCover: 'Back cover',
  pageBlock: 'Page block',
  frontCover: 'Front cover',
  lidPanel: 'Lid panel',
  spine: 'Spine',
} as const;

function owned(solid: Shape3D): Shape3D {
  return unwrap(clone(solid));
}

/** One toolhead throughout. The caller owns every solid. */
export function buildBookBox(plan: BookPlan): BookBox {
  return withScope((scope) => {
    const base = buildBookBase(scope, plan);
    const lid = buildBookLid(scope, plan);
    const spine = buildBookSpine(scope, plan);
    return {
      base: {
        name: 'Book base',
        bodies: [
          { name: BOOK_BODY.backCover, toolhead: 1, solid: owned(base.cover) },
          { name: BOOK_BODY.pageBlock, toolhead: 1, solid: owned(base.pageBlock) },
        ],
      },
      lidAndSpine: {
        name: 'Book lid and spine',
        bodies: [
          { name: BOOK_BODY.frontCover, toolhead: 1, solid: owned(lid.cover) },
          { name: BOOK_BODY.lidPanel, toolhead: 1, solid: owned(lid.panel) },
          { name: BOOK_BODY.spine, toolhead: 1, solid: owned(spine) },
        ],
      },
    };
  });
}

export function disposeBookBox(box: BookBox): void {
  disposeBookPieces([box.base, box.lidAndSpine]);
}

/** A spine solid from the hinge frame to where it stands in the book. The caller owns the result. */
export function spineInBook(plan: BookPlan, solid: Shape3D): Shape3D {
  // Half a turn about the diagonal swaps X with Z and reverses Y.
  const stood = rotate(solid, 180, { at: [0, 0, 0], axis: [1, 0, 1] });
  try {
    return translate(stood, [plan.spine.outerX, 0, plan.hinge.axisZ]);
  } finally {
    stood.delete();
  }
}

/**
 * A lid solid from the hinge frame to the book, `openDeg` from closed. It
 * prints at 90, in line with the spine. The caller owns the result.
 */
export function lidInBook(plan: BookPlan, solid: Shape3D, openDeg = 0): Shape3D {
  const { axisX, axisZ } = plan.hinge;
  const flipped = rotate(solid, 180, { at: [0, 0, 0], axis: [1, 0, 0] });
  const closed = translate(flipped, [axisX, 0, plan.z.top]);
  flipped.delete();
  if (openDeg === 0) return closed;
  try {
    return rotate(closed, -openDeg, { at: [axisX, 0, axisZ], axis: [0, 1, 0] });
  } finally {
    closed.delete();
  }
}

function moved(piece: BookPiece, shift: readonly [number, number, number]): BookPiece {
  return {
    ...piece,
    bodies: piece.bodies.map((body) => ({ ...body, solid: translate(body.solid, [...shift]) })),
  };
}

export interface BookBoxExport {
  readonly fileName: string;
  /** One plate, ready for `build3MFMultiPartBuffer`. */
  readonly pieces: readonly ThreeMFPiece[];
  readonly plateSizeMm: { readonly x: number; readonly y: number };
}

/** Both pieces side by side, the lid and spine first, hinge axis along Y. */
export function exportBookBox(plan: BookPlan): BookBoxExport {
  const box = buildBookBox(plan);
  const { base, lidAndSpine } = bookPrintFootprints(plan);
  const placed = [
    moved(box.lidAndSpine, [-lidAndSpine.xMin, 0, 0]),
    moved(box.base, [lidAndSpine.xMax - lidAndSpine.xMin + PLATE_GAP_MM - base.xMin, 0, 0]),
  ];
  try {
    const { columns, rows, heightUnits } = plan.structure;
    return {
      fileName: `book_box_${columns}x${rows}_${heightUnits}u`,
      pieces: meshBookPieces(placed),
      plateSizeMm: {
        x: lidAndSpine.xMax - lidAndSpine.xMin + PLATE_GAP_MM + base.xMax - base.xMin,
        y: Math.max(base.yMax - base.yMin, lidAndSpine.yMax - lidAndSpine.yMin),
      },
    };
  } finally {
    disposeBookBox(box);
    disposeBookPieces(placed);
  }
}
