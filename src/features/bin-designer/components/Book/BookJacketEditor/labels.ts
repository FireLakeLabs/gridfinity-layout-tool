import type { BookBodyRole, BookFixedRole, BookStructure } from '@/shared/types/book';
import { bookDecorationIndex } from '@/shared/utils/bookBodies';
import type { BookInkRole, BookInlayIssue } from '@/shared/utils/bookInlays';
import type { BookDecoration, BookFace } from '@/shared/types/bookJacket';

export const BODY_LABELS = {
  backCover: 'bookBox.part.backCover',
  pageBlock: 'bookBox.part.pageBlock',
  spine: 'bookBox.part.spine',
  frontCover: 'bookBox.part.frontCover',
  lidPanel: 'bookBox.part.lidPanel',
  title: 'bookBox.part.title',
  author: 'bookBox.part.author',
  spineText: 'bookBox.part.spineText',
  bands: 'bookBox.jacket.bands',
} as const satisfies Record<BookFixedRole | 'bands', string>;

export const DECORATION_LABELS = {
  text: 'bookBox.jacket.text',
  art: 'bookBox.jacket.art',
  frame: 'bookBox.jacket.frame',
  guards: 'bookBox.jacket.guards',
  rule: 'bookBox.jacket.rule',
} as const satisfies Record<BookDecoration['kind'], string>;

export const INLAY_MESSAGES = {
  capHeight: 'bookBox.inlay.tooSmall',
  glyphs: 'bookBox.inlay.unsupported',
  fit: 'bookBox.inlay.tooLong',
  stroke: 'bookBox.inlay.tooThin',
  topology: 'bookBox.jacket.svgTopology',
  overlap: 'bookBox.jacket.overlap',
} as const satisfies Record<BookInlayIssue, string>;

export const FACE_LABELS = {
  backCover: BODY_LABELS.backCover,
  spine: BODY_LABELS.spine,
  frontCover: BODY_LABELS.frontCover,
} as const satisfies Record<BookFace, string>;

export function bookRoleLabel(role: BookBodyRole, book: BookStructure) {
  const index = bookDecorationIndex(role);
  if (index === null) return BODY_LABELS[role as keyof typeof BODY_LABELS];
  return DECORATION_LABELS[book.jacket.decorations[index].kind];
}

export function bookIssueLabel(role: BookInkRole, issue: BookInlayIssue, book: BookStructure) {
  const index = bookDecorationIndex(role);
  const kind = index === null ? 'text' : book.jacket.decorations[index]?.kind;
  if (kind !== 'text' && issue === 'fit') return 'bookBox.jacket.artFit';
  if (kind !== 'text' && issue === 'stroke') return 'bookBox.jacket.artThin';
  return INLAY_MESSAGES[issue];
}
