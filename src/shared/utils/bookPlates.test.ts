import { describe, expect, it } from 'vitest';
import { bookPrintFootprints, resolveBookPlan } from './bookPlan';
import type { BookRect } from './bookPlan';
import {
  BOOK_PLATE_EDGE_MARGIN_MM,
  BOOK_PLATE_GAP_MM,
  planBookPlates,
  turnBookRect,
} from './bookPlates';
import type { BookPlacement, BookPlate } from './bookPlates';

const U1_BED = { x: 270, y: 270 };

function placedRect(plan: ReturnType<typeof resolveBookPlan>, placement: BookPlacement): BookRect {
  const rect = turnBookRect(bookPrintFootprints(plan)[placement.piece], placement.quarterTurns);
  return {
    xMin: rect.xMin + placement.x,
    xMax: rect.xMax + placement.x,
    yMin: rect.yMin + placement.y,
    yMax: rect.yMax + placement.y,
  };
}

function overlap(a: BookRect, b: BookRect): boolean {
  return a.xMin < b.xMax && b.xMin < a.xMax && a.yMin < b.yMax && b.yMin < a.yMax;
}

function expectCentredAndInside(
  plan: ReturnType<typeof resolveBookPlan>,
  plate: BookPlate,
  bed: { x: number; y: number }
): void {
  const rects = plate.placements.map((placement) => placedRect(plan, placement));
  const xMin = Math.min(...rects.map((r) => r.xMin));
  const xMax = Math.max(...rects.map((r) => r.xMax));
  const yMin = Math.min(...rects.map((r) => r.yMin));
  const yMax = Math.max(...rects.map((r) => r.yMax));
  expect(xMin + xMax).toBeCloseTo(0, 9);
  expect(yMin + yMax).toBeCloseTo(0, 9);
  expect(xMax - xMin).toBeCloseTo(plate.sizeMm.x, 9);
  expect(yMax - yMin).toBeCloseTo(plate.sizeMm.y, 9);
  expect(xMax - xMin).toBeLessThanOrEqual(bed.x - 2 * BOOK_PLATE_EDGE_MARGIN_MM);
  expect(yMax - yMin).toBeLessThanOrEqual(bed.y - 2 * BOOK_PLATE_EDGE_MARGIN_MM);
}

function expectApart(plan: ReturnType<typeof resolveBookPlan>, plate: BookPlate): void {
  const rects = plate.placements.map((placement) => placedRect(plan, placement));
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) expect(overlap(rects[i], rects[j])).toBe(false);
  }
}

describe('planBookPlates', () => {
  it('puts the first book on one Snapmaker U1 plate in a row, without turning a piece', () => {
    const plan = resolveBookPlan();
    const layout = planBookPlates(plan, U1_BED);
    expect(layout.fits).toBe(true);
    expect(layout.plates).toHaveLength(1);
    const [plate] = layout.plates;
    expect(plate.placements.map((p) => p.piece)).toEqual(['base', 'spine', 'lid']);
    expect(plate.placements.map((p) => p.quarterTurns)).toEqual([0, 0, 0]);
    expect(plate.sizeMm.x).toBeCloseTo(255.7, 6);
    expect(plate.sizeMm.y).toBeCloseTo(135.3, 6);
    expectCentredAndInside(plan, plate, U1_BED);
    const [base, spine, lid] = plate.placements.map((placement) => placedRect(plan, placement));
    expect(spine.xMin - base.xMax).toBeCloseTo(BOOK_PLATE_GAP_MM, 9);
    expect(lid.xMin - spine.xMax).toBeCloseTo(BOOK_PLATE_GAP_MM, 9);
  });

  it('lays the spine across the two covers when a row is too long for the bed', () => {
    const plan = resolveBookPlan();
    const bed = { x: 256, y: 256 };
    const layout = planBookPlates(plan, bed);
    expect(layout.plates).toHaveLength(1);
    const [plate] = layout.plates;
    const turns = new Map(plate.placements.map((p) => [p.piece, p.quarterTurns]));
    expect(turns.get('base')).toBe(0);
    expect(turns.get('lid')).toBe(0);
    expect(turns.get('spine')).toBe(1);
    expect(plate.sizeMm.x).toBeCloseTo(207.6, 6);
    expect(plate.sizeMm.y).toBeCloseTo(183.4, 6);
    expectCentredAndInside(plan, plate, bed);
    expectApart(plan, plate);
  });

  it('spreads over two plates when one cannot hold all three pieces', () => {
    const plan = resolveBookPlan({ columns: 3, rows: 4, heightUnits: 5 });
    const layout = planBookPlates(plan, U1_BED);
    expect(layout.fits).toBe(true);
    expect(layout.plates.map((plate) => plate.placements.map((p) => p.piece))).toEqual([
      ['base'],
      ['spine', 'lid'],
    ]);
    for (const plate of layout.plates) {
      expectCentredAndInside(plan, plate, U1_BED);
      expectApart(plan, plate);
    }
  });

  it('turns a piece that only fits its plate the other way round', () => {
    const plan = resolveBookPlan({ columns: 2, rows: 5, heightUnits: 3 });
    const bed = { x: 240, y: 160 };
    const layout = planBookPlates(plan, bed);
    expect(layout.fits).toBe(true);
    expect(layout.plates).toHaveLength(2);
    for (const plate of layout.plates) {
      expect(plate.placements.every((placement) => placement.quarterTurns === 1)).toBe(true);
      expectCentredAndInside(plan, plate, bed);
      expectApart(plan, plate);
    }
  });

  it('gives each piece a plate of its own when no two can share one', () => {
    const plan = resolveBookPlan({ columns: 2, rows: 5, heightUnits: 3 });
    const bed = { x: 240, y: 150 };
    const layout = planBookPlates(plan, bed);
    expect(layout.fits).toBe(true);
    expect(layout.plates.map((plate) => plate.placements.map((p) => p.piece))).toEqual([
      ['base'],
      ['spine'],
      ['lid'],
    ]);
    for (const plate of layout.plates) expectCentredAndInside(plan, plate, bed);
  });

  it('says so when a piece is larger than the bed', () => {
    const plan = resolveBookPlan({ columns: 6, rows: 7, heightUnits: 4 });
    const layout = planBookPlates(plan, U1_BED);
    expect(layout.fits).toBe(false);
    expect(layout.plates).toHaveLength(3);
  });

  it('places every piece once and never overlaps two, whatever the book', () => {
    for (let columns = 1; columns <= 4; columns++) {
      for (let rows = 1; rows <= 5; rows++) {
        const plan = resolveBookPlan({ columns, rows, heightUnits: 4 });
        for (const bed of [U1_BED, { x: 180, y: 180 }, { x: 350, y: 320 }]) {
          const layout = planBookPlates(plan, bed);
          const pieces = layout.plates.flatMap((plate) => plate.placements.map((p) => p.piece));
          expect([...pieces].sort()).toEqual(['base', 'lid', 'spine']);
          for (const plate of layout.plates) {
            expectApart(plan, plate);
            if (layout.fits) expectCentredAndInside(plan, plate, bed);
          }
        }
      }
    }
  });
});
