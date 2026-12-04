/**
 * The solid bodies a book box is made of, in the one order every producer and
 * reader of a book mesh uses: a mesh's face group `tag` is an index into this
 * list.
 */

import { BOOK_TEXT_ROLES } from '@/shared/types/book';
import type { BookShellRole, BookTextRole } from '@/shared/types/book';
import type { BookBodyInfo, BookBodyRole, BookPieceId, BookStructure } from '@/shared/types/book';

/** What a slicer shows for each body and piece. */
export const BOOK_BODY_NAMES: { readonly [R in BookBodyRole]: string } = {
  backCover: 'Back cover',
  pageBlock: 'Page block',
  frontCover: 'Front cover',
  lidPanel: 'Lid panel',
  spine: 'Spine',
  title: 'Title',
  author: 'Author',
  spineText: 'Spine text',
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

export const BOOK_INLAY_HOSTS = {
  title: 'frontCover',
  author: 'frontCover',
  spineText: 'spine',
} as const satisfies Record<BookTextRole, BookBodyRole>;

const SHELL: readonly (readonly [BookShellRole, BookPieceId])[] = [
  ['backCover', 'base'],
  ['pageBlock', 'base'],
  ['frontCover', 'lid'],
  ['lidPanel', 'lid'],
  ['spine', 'spine'],
];

export function listBookShellBodies(
  structure: BookStructure
): (BookBodyInfo & { role: BookShellRole })[] {
  return SHELL.map(([role, piece]) => ({
    role,
    piece,
    group: piece,
    toolhead: structure.toolheads[role],
  }));
}

export function listBookBodies(structure: BookStructure): readonly BookBodyInfo[] {
  const shell = listBookShellBodies(structure);
  return [
    ...shell,
    ...BOOK_TEXT_ROLES.flatMap((role): BookBodyInfo[] => {
      if (!structure.text[role].text.trim()) return [];
      const piece = BOOK_INLAY_HOSTS[role] === 'spine' ? 'spine' : 'lid';
      return [{ role, piece, group: piece, toolhead: structure.toolheads[role] }];
    }),
  ];
}
