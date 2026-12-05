/**
 * The solid bodies a book box is made of, in the one order every producer and
 * reader of a book mesh uses: a mesh's face group `tag` is an index into this
 * list.
 */

import { BOOK_TEXT_ROLES, bookSpineLabel } from '@/shared/types/book';
import type { BookFixedRole, BookShellRole, BookTextRole } from '@/shared/types/book';
import type { BookBodyInfo, BookBodyRole, BookPieceId, BookStructure } from '@/shared/types/book';

import type { BookFace } from '@/shared/types/bookJacket';

/** What a slicer shows for each body and piece. */
export const BOOK_BODY_NAMES: { readonly [R in BookFixedRole | 'bands']: string } = {
  backCover: 'Back cover',
  pageBlock: 'Page block',
  frontCover: 'Front cover',
  lidPanel: 'Lid panel',
  spine: 'Spine',
  title: 'Title',
  author: 'Author',
  spineText: 'Spine text',
  bands: 'Raised bands',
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
} as const satisfies Record<BookTextRole, BookFace>;

const FACE_PIECES: Record<BookFace, BookPieceId> = {
  backCover: 'base',
  spine: 'spine',
  frontCover: 'lid',
};

export const bookDecorationRole = (index: number): `jacket:${number}` => `jacket:${index}`;

export const bookOutlineRole = (index: number): `outline:${number}` => `outline:${index}`;
export const isBookOutline = (role: BookBodyRole) => role.startsWith('outline:');

export function bookDecorationIndex(role: BookBodyRole): number | null {
  return role.startsWith('jacket:') || isBookOutline(role)
    ? Number(role.slice(role.indexOf(':') + 1))
    : null;
}

export function bookInkHost(role: BookBodyRole, structure: BookStructure): BookFace | undefined {
  const index = bookDecorationIndex(role);
  if (index !== null) return structure.jacket.decorations[index]?.face;
  if (role === 'bands') return 'spine';
  const textRole = BOOK_TEXT_ROLES.find((key) => key === role);
  return textRole
    ? (structure.text[textRole].placement?.face ?? BOOK_INLAY_HOSTS[textRole])
    : undefined;
}

export function bookInkToolhead(structure: BookStructure, role: BookBodyRole) {
  const index = bookDecorationIndex(role);
  if (index === null)
    return role === 'bands' ? structure.jacket.bands : structure.toolheads[role as BookFixedRole];
  const item = structure.jacket.decorations[index];
  return item.kind === 'panel' && isBookOutline(role) ? item.outlineToolhead : item.toolhead;
}

export function bookBodyName(role: BookBodyRole, structure: BookStructure): string {
  const index = bookDecorationIndex(role);
  if (index === null) return BOOK_BODY_NAMES[role as keyof typeof BOOK_BODY_NAMES];
  const item = structure.jacket.decorations[index];
  const labels = {
    panel: 'Panel fill',
    art: 'Artwork',
    text: 'Lettering',
    frame: 'Frame',
    guards: 'Corner guards',
    rule: 'Rule',
  };
  return `${isBookOutline(role) ? 'Panel outline' : labels[item.kind]} ${index + 1}`;
}

const SHELL: readonly (readonly [BookShellRole, BookPieceId])[] = [
  ['backCover', 'base'],
  ['pageBlock', 'base'],
  ['frontCover', 'lid'],
  ['lidPanel', 'lid'],
  ['spine', 'spine'],
];

function listBookRawShellBodies(
  structure: BookStructure
): (BookBodyInfo & { role: BookShellRole })[] {
  return SHELL.map(([role, piece]) => ({
    role,
    piece,
    group: piece,
    toolhead: structure.toolheads[role],
  }));
}

export function listBookPaintBodies(structure: BookStructure): readonly BookBodyInfo[] {
  const shell = listBookRawShellBodies(structure);
  return [
    ...shell,
    ...BOOK_TEXT_ROLES.flatMap((role): BookBodyInfo[] => {
      const text =
        role === 'spineText' ? bookSpineLabel(structure) : structure.text[role].text.trim();
      if (!text) return [];
      const piece = FACE_PIECES[structure.text[role].placement?.face ?? BOOK_INLAY_HOSTS[role]];
      return [{ role, piece, group: piece, toolhead: structure.toolheads[role] }];
    }),
    ...structure.jacket.decorations.flatMap((item, index): BookBodyInfo[] => {
      if (item.kind === 'text' && !item.text.trim()) return [];
      const piece = FACE_PIECES[item.face];
      const fill = {
        role: bookDecorationRole(index),
        piece,
        group: piece,
        toolhead: item.toolhead,
      };
      return item.kind === 'panel'
        ? [fill, { ...fill, role: bookOutlineRole(index), toolhead: item.outlineToolhead }]
        : [fill];
    }),
    ...(structure.jacket.bands === null
      ? []
      : [
          {
            role: 'bands' as const,
            piece: 'spine' as const,
            group: 'spine' as const,
            toolhead: structure.jacket.bands,
          },
        ]),
  ];
}

export function mergedBookShellRole(role: BookShellRole, structure: BookStructure): BookShellRole {
  const host = role === 'pageBlock' ? 'backCover' : role === 'lidPanel' ? 'frontCover' : role;
  return structure.toolheads[host] === structure.toolheads[role] ? host : role;
}

export function listBookShellBodies(structure: BookStructure) {
  return listBookRawShellBodies(structure).filter(
    ({ role }) => mergedBookShellRole(role, structure) === role
  );
}

export function listBookBodies(structure: BookStructure): readonly BookBodyInfo[] {
  return listBookPaintBodies(structure).filter(({ role, toolhead }) => {
    const host = bookInkHost(role, structure);
    if (host) {
      const index = bookDecorationIndex(role);
      const item = index === null ? undefined : structure.jacket.decorations[index];
      return (
        structure.toolheads[host] !== toolhead &&
        !(isBookOutline(role) && item?.kind === 'panel' && item.toolhead === toolhead)
      );
    }
    const shell = SHELL.find(([key]) => key === role);
    return shell !== undefined && mergedBookShellRole(shell[0], structure) === role;
  });
}
