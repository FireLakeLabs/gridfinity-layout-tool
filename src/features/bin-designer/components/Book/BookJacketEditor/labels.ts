import type { useTranslation } from '@/i18n';
import type { BookBodyRole, BookFixedRole, BookStructure } from '@/shared/types/book';
import { bookDecorationIndex, isBookOutline } from '@/shared/utils/bookBodies';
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
  panel: 'bookBox.jacket.panel',
  guards: 'bookBox.jacket.guards',
  rule: 'bookBox.jacket.rule',
} as const satisfies Record<BookDecoration['kind'], string>;

export const INLAY_MESSAGES = {
  capHeight: 'bookBox.inlay.tooSmall',
  glyphs: 'bookBox.inlay.unsupported',
  fit: 'bookBox.inlay.tooLong',
  stroke: 'bookBox.jacket.artThin',
  topology: 'bookBox.jacket.svgTopology',
  overlap: 'bookBox.jacket.overlap',
  panelToolhead: 'bookBox.jacket.panelToolhead',
} as const satisfies Record<Extract<BookInlayIssue, string>, string>;

export const FACE_LABELS = {
  backCover: BODY_LABELS.backCover,
  spine: BODY_LABELS.spine,
  frontCover: BODY_LABELS.frontCover,
} as const satisfies Record<BookFace, string>;

export function bookRoleLabel(role: BookBodyRole, book: BookStructure) {
  const index = bookDecorationIndex(role);
  if (index === null) return BODY_LABELS[role as keyof typeof BODY_LABELS];
  if (isBookOutline(role)) return 'bookBox.jacket.panelOutline';
  return DECORATION_LABELS[book.jacket.decorations[index].kind];
}

export function bookIssueMessage(
  t: ReturnType<typeof useTranslation>,
  role: BookInkRole,
  issue: BookInlayIssue,
  book: BookStructure
) {
  if (typeof issue !== 'string') return t('bookBox.inlay.tooThin', { glyph: issue.glyph });
  const index = bookDecorationIndex(role);
  const kind = index === null ? 'text' : book.jacket.decorations[index]?.kind;
  if (kind !== 'text' && issue === 'fit') return t('bookBox.jacket.artFit');
  return t(INLAY_MESSAGES[issue]);
}
