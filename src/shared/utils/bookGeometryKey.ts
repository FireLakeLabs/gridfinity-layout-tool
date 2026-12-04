import { BOOK_FIT_KEYS } from '@/shared/constants/bookFit';
import { BOOK_TEXT_ROLES, bookSpineLabel } from '@/shared/types/book';
import type { BookStructure } from '@/shared/types/book';
import { listBookBodies } from './bookBodies';

export function bookGeometryKey(book: BookStructure): string {
  return JSON.stringify([
    book.columns,
    book.rows,
    book.heightUnits,
    book.magnetId,
    book.closureMagnets,
    book.snapLatch,
    book.volume,
    book.halfPockets,
    book.binMagnets,
    ...BOOK_FIT_KEYS.map((key) => book.fit[key]),
    ...BOOK_TEXT_ROLES.map((role) => {
      const field = book.text[role];
      const text = role === 'spineText' ? bookSpineLabel(book) : field.text.trim();
      return text ? [text, field.capHeightMm, field.font, field.placement] : null;
    }),
    listBookBodies(book).map(({ role }) => role),
    book.jacket.bands !== null,
    book.jacket.pageTexture,
    book.jacket.decorations.map(({ toolhead: _toolhead, ...geometry }) => geometry),
  ]);
}
