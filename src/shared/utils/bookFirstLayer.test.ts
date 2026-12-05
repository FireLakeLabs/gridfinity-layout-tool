import { beforeAll, describe, expect, it } from 'vitest';
import { loadTestFonts } from '@/test/loadTestFonts';
import { getTypeMeasurer } from '@/features/generation/worker/generators/textBuilder';
import { DEFAULT_BOOK_STRUCTURE } from '@/shared/types/book';
import type { BookStructure } from '@/shared/types/book';
import { bookFirstLayer, bookToolChangeHeight } from './bookFirstLayer';
import { planBookInlays } from './bookInlays';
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

describe('panel first-layer adjacency', () => {
  beforeAll(() => loadTestFonts(['atkinson']));
  function panelCase(
    art: 1 | 3,
    spine: 1 | 2 | 3,
    spineText: 1 | 2,
    face: 'frontCover' | 'backCover' = 'frontCover'
  ) {
    const position = { face, x: 50, y: 50, turn: 0 } as const;
    const plan = resolveBookPlan({
      ...lettered,
      columns: 3,
      rows: 4,
      text: { ...lettered.text, title: { text: '', capHeightMm: 8 } },
      toolheads: { ...defaults.toolheads, spine, spineText },
      jacket: {
        ...defaults.jacket,
        decorations: [
          {
            ...position,
            kind: 'panel',
            toolhead: 2,
            outlineToolhead: 3,
            widthMm: 70,
            heightMm: 80,
            radiusMm: 8,
            outlineMm: 3,
          },
          {
            ...position,
            kind: 'art',
            toolhead: art,
            sizeMm: 18,
            regions: [
              {
                outer: [
                  { x: 0, y: 0 },
                  { x: 1, y: 0 },
                  { x: 1, y: 1 },
                  { x: 0, y: 1 },
                ],
                holes: [],
              },
            ],
          },
        ],
      },
    });
    const { inlays, issues } = planBookInlays(plan, getTypeMeasurer());
    expect(issues).toEqual({});
    return bookFirstLayer(
      plan.structure,
      [face === 'frontCover' ? 'lid' : 'base', 'spine'],
      inlays
    );
  }

  it('orders cover-colored artwork only against its fill', () => {
    expect(panelCase(1, 1, 1)).toEqual({ order: [3, 1, 2], conflict: false });
  });

  it('does not make an enclosed fill precede cover material', () => {
    expect(panelCase(3, 2, 1)).toEqual({ order: [3, 1, 2], conflict: false });
  });

  it('orders back-cover ink against its fill and detects a cross-piece cycle', () => {
    expect(panelCase(1, 2, 1, 'backCover')).toEqual({ order: [3, 1, 2], conflict: false });
    expect(panelCase(3, 3, 2, 'backCover').conflict).toBe(true);
  });

  it('names the actual interfaces when shared inks create a cycle', () => {
    const result = panelCase(3, 3, 2);
    expect(result.conflict).toBe(true);
    expect(result.conflicts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ inkName: 'Artwork 2', hostName: 'Panel fill 1' }),
        expect.objectContaining({ inkName: 'Spine text', hostName: 'Spine' }),
      ])
    );
  });
});
