/**
 * The solid bodies a book box is made of, in the one order every producer and
 * reader of a book mesh uses: a mesh's face group `tag` is an index into this
 * list.
 */

import type { BookBodyInfo, BookBodyRole, BookPieceId, BookStructure } from '@/shared/types/book';

/** What a slicer shows for each body and piece. */
export const BOOK_BODY_NAMES: { readonly [R in BookBodyRole]: string } = {
  backCover: 'Back cover',
  pageBlock: 'Page block',
  frontCover: 'Front cover',
  lidPanel: 'Lid panel',
  spine: 'Spine',
};

export const BOOK_PIECE_NAMES: { readonly [P in BookPieceId]: string } = {
  base: 'Book base',
  spine: 'Book spine',
  lid: 'Book lid',
};

/** File name suffix for a piece exported on its own. */
export const BOOK_PIECE_FILE_SUFFIX: { readonly [P in BookPieceId]: string } = {
  base: 'base',
  spine: 'spine',
  lid: 'lid',
};

export const BOOK_PIECE_IDS: readonly BookPieceId[] = ['base', 'spine', 'lid'];

/** The export file name's stem, without an extension. */
export function bookFileStem(structure: BookStructure): string {
  return `book_box_${structure.columns}x${structure.rows}_${structure.heightUnits}u`;
}

/** One toolhead throughout, until a book carries its own colours. */
export function listBookBodies(_structure: BookStructure): readonly BookBodyInfo[] {
  return [
    { role: 'backCover', piece: 'base', group: 'base', toolhead: 1 },
    { role: 'pageBlock', piece: 'base', group: 'base', toolhead: 1 },
    { role: 'frontCover', piece: 'lid', group: 'lid', toolhead: 1 },
    { role: 'lidPanel', piece: 'lid', group: 'lid', toolhead: 1 },
    { role: 'spine', piece: 'spine', group: 'spine', toolhead: 1 },
  ];
}
