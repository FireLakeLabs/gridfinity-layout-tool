import { describe, expect, it } from 'vitest';
import { DEFAULT_BOOK_STRUCTURE } from '@/shared/types/book';
import type { BookStructure } from '@/shared/types/book';
import { bookFirstLayer } from './bookFirstLayer';

const defaults = DEFAULT_BOOK_STRUCTURE;
const lettered: BookStructure = {
  ...defaults,
  text: {
    ...defaults.text,
    title: { text: 'Title', capHeightMm: 6 },
    spineText: { text: 'Spine', capHeightMm: 6 },
  },
};

describe('bookFirstLayer', () => {
  it('orders the ink before the host and includes tools used higher up', () => {
    expect(bookFirstLayer(lettered, ['base', 'lid', 'spine'])).toEqual({
      order: [2, 3, 1],
      conflict: false,
    });
    expect(bookFirstLayer(lettered, ['base'])).toEqual({ order: undefined, conflict: false });
  });

  it('reports conflicting preferences only if those pieces share a plate', () => {
    const book: BookStructure = {
      ...lettered,
      toolheads: { ...lettered.toolheads, spine: 3, spineText: 1 },
    };
    expect(bookFirstLayer(book, ['lid', 'spine']).conflict).toBe(true);
    expect(bookFirstLayer(book, ['lid'])).toEqual({ order: [2, 3, 1], conflict: false });
    expect(bookFirstLayer(book, ['spine'])).toEqual({ order: [1, 3], conflict: false });
  });
});
