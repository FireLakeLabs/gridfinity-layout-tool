import { describe, expect, it } from 'vitest';
import { createDefaultLayout } from '@/core/constants';
import { binId, gridUnits, heightUnits, mm } from '@/core/types';
import type { BookBin } from '@/shared/types/book';
import { createTestBin } from '@/test/testUtils';
import { planFilledBookPlates } from './bookBinPlates';
import { BOOK_U1_BED, bookBinPosition, matchingBookBin } from './bookBinParams';
import {
  bookBinPlacementIssues,
  canPlaceBookBin,
  firstBookBinFit,
  invalidBookBins,
} from './bookBins';
import { bookFromSelection } from './bookFromSelection';
import { resolveBookPlan } from './bookPlan';

const slot: BookBin = {
  id: 'one',
  x: 0,
  y: 0,
  width: 1,
  depth: 1,
  height: 4,
  label: '',
  toolhead: 2,
};

describe('book bins', () => {
  it('shares drawer placement rules for collisions, edges and height', () => {
    const { structure } = resolveBookPlan({ bins: [slot] });
    const second = { ...slot, id: 'two' };
    expect(canPlaceBookBin(structure, slot)).toBe(true);
    expect(canPlaceBookBin(structure, second)).toBe(false);
    expect(canPlaceBookBin(structure, { ...second, x: 2 })).toBe(false);
    expect(canPlaceBookBin(structure, { ...second, x: 1, height: 5 })).toBe(false);
    expect(firstBookBinFit(structure, second)).toMatchObject({ x: 1, y: 0 });
    expect(invalidBookBins({ ...structure, heightUnits: 3 })).toEqual(new Set(['one']));
  });

  it('only registers fractional dimensions and positions in half pockets', () => {
    const bin = { ...slot, width: 0.5, x: 0.5 };
    const standard = resolveBookPlan();
    const half = resolveBookPlan({ halfPockets: true, binMagnets: true });
    expect(canPlaceBookBin(standard.structure, bin)).toBe(false);
    expect(canPlaceBookBin(half.structure, bin)).toBe(true);
    expect(matchingBookBin(half, bin)).toMatchObject({
      width: 1,
      depth: 2,
      gridUnitMm: 21,
      height: 4,
      base: {
        style: 'magnet',
        halfSockets: false,
        stackingLip: true,
        magnetDepth: half.binMagnets.pocketDepthMm,
      },
    });
    expect(bookBinPosition(half, bin)).toEqual([-10.5, -42, half.z.pocketFloor]);
  });

  it('packs multiple copies into centered plates grouped by toolhead', () => {
    const bins = Array.from({ length: 24 }, (_, i): BookBin => ({
      ...slot,
      id: String(i),
      width: 0.5,
      depth: 0.5,
      x: (i % 4) / 2,
      y: Math.floor(i / 4) / 2,
      toolhead: i === 0 ? 4 : 2,
    }));
    const plan = resolveBookPlan({ bins, halfPockets: true });
    const layout = planFilledBookPlates(plan, BOOK_U1_BED);
    expect(layout.view.fits).toBe(true);
    expect(layout.bins).toHaveLength(2);
    expect(
      layout.bins.flatMap(({ placements }) => placements).map(({ bin }) => bin.id)
    ).toHaveLength(24);
    for (const plate of layout.bins) {
      expect(new Set(plate.placements.map(({ bin }) => bin.toolhead)).size).toBe(1);
      const halfSpan = (21 - 0.5) / 2;
      const xs = plate.placements.map(({ x }) => x);
      expect(Math.max(...xs) + halfSpan).toBeCloseTo(plate.sizeMm.x / 2);
      expect(Math.min(...xs) - halfSpan).toBeCloseTo(-plate.sizeMm.x / 2);
    }
  });
});

describe('book from a layout selection', () => {
  const layout = createDefaultLayout();

  it('preserves fractional sizes and copies labels into a printable book', () => {
    const a = createTestBin({
      width: gridUnits(0.5),
      depth: gridUnits(1),
      label: 'Screws',
      height: heightUnits(4),
    });
    const b = createTestBin({
      id: binId('second'),
      width: gridUnits(0.5),
      depth: gridUnits(1),
      x: gridUnits(6),
      height: heightUnits(5),
    });
    const result = bookFromSelection(layout, [a, b]);
    expect(result).toMatchObject({ columns: 1, rows: 1, heightUnits: 5, halfPockets: true });
    expect(result?.bins.map(({ x, label }) => [x, label])).toEqual([
      [0, 'Screws'],
      [0.5, b.label],
    ]);
    expect(result && invalidBookBins(result).size).toBe(0);
  });

  it('rounds the book height up around a fractional-height bin', () => {
    const book = bookFromSelection(layout, [createTestBin({ height: heightUnits(3.5) })]);
    expect(book?.heightUnits).toBe(4);
    expect(book?.bins[0].height).toBe(3.5);
    expect(book && resolveBookPlan(book).structure.bins[0].height).toBe(3.5);
  });

  it('tries other positions when the first arrangement fails', () => {
    const selection = [
      [4, 3],
      [5, 1],
      [2, 2],
      [2, 1],
    ].map(([width, depth], index) =>
      createTestBin({ id: binId(String(index)), width: gridUnits(width), depth: gridUnits(depth) })
    );
    const book = bookFromSelection(layout, selection);
    expect(book?.bins).toHaveLength(4);
    expect(book && invalidBookBins(book).size).toBe(0);
  });

  it('rejects tall bins, wide footprints and custom pitches', () => {
    expect(bookFromSelection(layout, [createTestBin({ height: heightUnits(10) })])).toBeNull();
    expect(
      bookFromSelection(layout, [createTestBin({ width: gridUnits(7), depth: gridUnits(7) })])
    ).toBeNull();
    expect(bookFromSelection({ ...layout, gridUnitMmY: mm(21) }, [createTestBin()])).toBeNull();
  });
});

it('identifies the field and cause of each rejected bin placement', () => {
  const { structure } = resolveBookPlan();
  const bins = [
    slot,
    { ...slot, id: 'pitch', x: 0.5 },
    { ...slot, id: 'empty', width: 0 },
    { ...slot, id: 'tall', height: structure.heightUnits + 1 },
    { ...slot, id: 'collision' },
    { ...slot, id: 'edge', y: structure.rows },
  ];
  expect(bookBinPlacementIssues({ ...structure, bins })).toMatchObject([
    { index: 0, field: 'x', reason: 'collision', blockingId: 'pitch' },
    { index: 1, field: 'x', reason: 'pitch' },
    { index: 2, field: 'width', reason: 'positive' },
    { index: 3, field: 'height', reason: 'height' },
    { index: 4, field: 'x', reason: 'collision', blockingId: 'one' },
    { index: 5, field: 'y', reason: 'exceeds_depth' },
  ]);
});
