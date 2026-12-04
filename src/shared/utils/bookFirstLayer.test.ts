import { describe, expect, it } from 'vitest';
import { DEFAULT_BOOK_STRUCTURE } from '@/shared/types/book';
import type { BookStructure } from '@/shared/types/book';
import { bookFirstLayer, bookToolChangeHeight } from './bookFirstLayer';
import { resolveBookPlan } from './bookPlan';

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

describe('book tool-change height', () => {
  it('accounts for a high page-block and lid-panel tool change', () => {
    const book = DEFAULT_BOOK_STRUCTURE;
    const plan = resolveBookPlan({
      toolheads: { ...book.toolheads, pageBlock: 3, lidPanel: 2 },
    });
    expect(bookToolChangeHeight(plan, ['base', 'lid', 'spine'])).toBeCloseTo(5.4);
    expect(bookToolChangeHeight(plan, ['spine'])).toBe(0);
  });

  it('keeps the latch in the page block and lid tool-change band', () => {
    const pieces = ['base', 'lid', 'spine'] as const;
    expect(bookToolChangeHeight(resolveBookPlan({ snapLatch: true }), pieces)).toBe(
      bookToolChangeHeight(resolveBookPlan({ snapLatch: false }), pieces)
    );
  });

  it('keeps relief and same-tool inlays out of the color-change band', () => {
    const book = DEFAULT_BOOK_STRUCTURE;
    const plan = resolveBookPlan({
      toolheads: { ...book.toolheads, spine: 4 },
      jacket: { ...book.jacket, bands: 4 },
    });
    expect(bookToolChangeHeight(plan, ['spine'])).toBe(0);
  });
});
