/**
 * A whole book box as the two pieces it prints as, and the moves that carry
 * those pieces from their printed poses into the closed or open book.
 */

import { clone, fuseAll, rotate, translate, unwrap, withScope } from 'brepjs';
import type { Shape3D, ValidSolid } from 'brepjs';
import type { BookBodyRole, BookPieceId } from '@/shared/types/book';
import { BOOK_BODY_NAMES, BOOK_PIECE_NAMES, listBookBodies } from '@/shared/utils/bookBodies';
import { joinBookParts } from '@/shared/utils/bookMesh';
import type { BookJoinedMesh } from '@/shared/utils/bookMesh';
import type { BookPlan } from '@/shared/utils/bookPlan';
import { buildBookBase } from './bookBase';
import { buildBookLid, buildBookSpine } from './bookLid';
import { disposeBookPieces, meshBookSolid } from './bookMesh';
import type { BookBody, BookPiece } from './bookTypes';

export interface BookBox {
  /** In the assembled frame, which is also how it prints. */
  readonly base: BookPiece;
  /** In the hinge frame. One piece, so a slicer cannot part the hinge's halves. */
  readonly lidAndSpine: BookPiece;
  /** The same bodies in `listBookBodies` order. */
  readonly bodies: readonly BookBody[];
}

/** The caller owns every solid. */
export function buildBookBox(plan: BookPlan): BookBox {
  return withScope((scope) => {
    const base = buildBookBase(scope, plan);
    const lid = buildBookLid(scope, plan);
    const solids: { readonly [R in BookBodyRole]: Shape3D } = {
      backCover: base.cover,
      pageBlock: base.pageBlock,
      frontCover: lid.cover,
      lidPanel: lid.panel,
      spine: buildBookSpine(scope, plan),
    };
    const listed = listBookBodies(plan.structure);
    const bodies = listed.map((info): BookBody => ({
      name: BOOK_BODY_NAMES[info.role],
      toolhead: info.toolhead,
      solid: unwrap(clone(solids[info.role])),
    }));
    const piece = (id: BookPieceId): BookPiece => ({
      name: BOOK_PIECE_NAMES[id],
      bodies: bodies.filter((_, index) => listed[index].piece === id),
    });
    return { base: piece('base'), lidAndSpine: piece('lidAndSpine'), bodies };
  });
}

export function disposeBookBox(box: BookBox): void {
  disposeBookPieces([box.base, box.lidAndSpine]);
}

/**
 * Every body in one mesh at the export tolerances, each in the frame it
 * prints in. The preview draws this mesh and the 3MF is written from it.
 */
export function meshBookBox(plan: BookPlan): BookJoinedMesh {
  const box = buildBookBox(plan);
  try {
    return joinBookParts(box.bodies.map((body) => meshBookSolid(body.solid)));
  } finally {
    disposeBookBox(box);
  }
}

/**
 * A piece's bodies as one shape, for a format that carries no bodies. The lid
 * and spine stay two solids, linked by the hinge. The caller owns the result.
 */
export function fuseBookPiece(piece: BookPiece): Shape3D {
  return unwrap(fuseAll(piece.bodies.map((body) => body.solid) as ValidSolid[]));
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
