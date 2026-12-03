/**
 * A whole book box as the three pieces it prints as, and the moves that carry
 * those pieces from their printed poses into the closed or open book.
 */

import { clone, fuseAll, rotate, translate, unwrap, withScope } from 'brepjs';
import type { Shape3D, ValidSolid } from 'brepjs';
import type { BookBodyRole, BookPieceId } from '@/shared/types/book';
import {
  BOOK_BODY_NAMES,
  BOOK_PIECE_IDS,
  BOOK_PIECE_NAMES,
  listBookBodies,
} from '@/shared/utils/bookBodies';
import { joinBookParts } from '@/shared/utils/bookMesh';
import type { BookJoinedMesh } from '@/shared/utils/bookMesh';
import { bookSpineTiltDeg } from '@/shared/utils/bookMoves';
import type { BookPlan } from '@/shared/utils/bookPlan';
import { buildBookBase } from './bookBase';
import { buildBookLid, buildBookSpine } from './bookLid';
import { disposeBookPieces, meshBookSolid } from './bookMesh';
import type { BookBody, BookPiece } from './bookTypes';

export interface BookBox {
  /** Each in the frame it prints in, which `bookPlan` describes. */
  readonly pieces: { readonly [P in BookPieceId]: BookPiece };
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
    return { pieces: { base: piece('base'), spine: piece('spine'), lid: piece('lid') }, bodies };
  });
}

export function listBookPieces(box: BookBox): readonly BookPiece[] {
  return BOOK_PIECE_IDS.map((id) => box.pieces[id]);
}

export function disposeBookBox(box: BookBox): void {
  disposeBookPieces(listBookPieces(box));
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

/** A piece's bodies as one shape, for a format that carries no bodies. The caller owns the result. */
export function fuseBookPiece(piece: BookPiece): Shape3D {
  if (piece.bodies.length === 1) return unwrap(clone(piece.bodies[0].solid));
  return unwrap(fuseAll(piece.bodies.map((body) => body.solid) as ValidSolid[]));
}

/** Turns a solid about the base's hinge as the spine leans back. The caller owns the result. */
function leanedBack(plan: BookPlan, solid: Shape3D, tiltDeg: number): Shape3D {
  if (tiltDeg === 0) return unwrap(clone(solid));
  const { axisX, backAxisZ } = plan.hinge;
  return rotate(solid, -tiltDeg, { at: [axisX, 0, backAxisZ], axis: [0, 1, 0] });
}

/**
 * A spine solid from its printed frame to where it stands in the book with the
 * lid `openDeg` from closed. The caller owns the result.
 */
export function spineInBook(plan: BookPlan, solid: Shape3D, openDeg = 0): Shape3D {
  // Half a turn about the diagonal swaps X with Z and reverses Y.
  const turned = rotate(solid, 180, { at: [0, 0, 0], axis: [1, 0, 1] });
  const stood = translate(turned, [plan.cover.xMin, 0, plan.hinge.frontAxisZ]);
  turned.delete();
  try {
    return leanedBack(plan, stood, bookSpineTiltDeg(openDeg));
  } finally {
    stood.delete();
  }
}

/** A lid solid from its printed frame to the book, `openDeg` from closed. The caller owns the result. */
export function lidInBook(plan: BookPlan, solid: Shape3D, openDeg = 0): Shape3D {
  const { axisX, frontAxisZ } = plan.hinge;
  const tiltDeg = bookSpineTiltDeg(openDeg);
  const flipped = rotate(solid, 180, { at: [0, 0, 0], axis: [1, 0, 0] });
  const closed = translate(flipped, [axisX, 0, plan.z.top]);
  flipped.delete();
  const swung = rotate(closed, -(openDeg - tiltDeg), {
    at: [axisX, 0, frontAxisZ],
    axis: [0, 1, 0],
  });
  closed.delete();
  try {
    return leanedBack(plan, swung, tiltDeg);
  } finally {
    swung.delete();
  }
}
