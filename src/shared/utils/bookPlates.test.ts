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

describe('planBookPlates', () => {
  it('puts the first book on one Snapmaker U1 plate without turning a piece', () => {
    const plan = resolveBookPlan();
    const layout = planBookPlates(plan, U1_BED);
    expect(layout.fits).toBe(true);
    expect(layout.plates).toHaveLength(1);
    const [plate] = layout.plates;
    expect(plate.placements.map((p) => p.piece)).toEqual(['lidAndSpine', 'base']);
    expect(plate.placements.map((p) => p.quarterTurns)).toEqual([0, 0]);
    expect(plate.sizeMm.x).toBeCloseTo(236.9, 6);
    expect(plate.sizeMm.y).toBeCloseTo(135.3, 6);
    expectCentredAndInside(plan, plate, U1_BED);
    const [lid, base] = plate.placements.map((placement) => placedRect(plan, placement));
    expect(base.xMin - lid.xMax).toBeCloseTo(BOOK_PLATE_GAP_MM, 9);
  });

  it('turns a piece when that is what lets both share a plate', () => {
    // At 9U the spine is tall enough that the two no longer fit side by side.
    const plan = resolveBookPlan({ columns: 2, rows: 3, heightUnits: 9 });
    const layout = planBookPlates(plan, U1_BED);
    expect(layout.plates).toHaveLength(1);
    const [plate] = layout.plates;
    expect(plate.placements.map((p) => p.quarterTurns)).toEqual([1, 0]);
    expectCentredAndInside(plan, plate, U1_BED);
    const [first, second] = plate.placements.map((placement) => placedRect(plan, placement));
    expect(overlap(first, second)).toBe(false);
  });

  it('gives each piece its own plate when they cannot share one', () => {
    const plan = resolveBookPlan({ columns: 3, rows: 4, heightUnits: 5 });
    const layout = planBookPlates(plan, U1_BED);
    expect(layout.fits).toBe(true);
    expect(layout.plates).toHaveLength(2);
    expect(layout.plates.map((plate) => plate.placements[0].piece)).toEqual([
      'lidAndSpine',
      'base',
    ]);
    for (const plate of layout.plates) expectCentredAndInside(plan, plate, U1_BED);
  });

  it('turns a piece that only fits its plate the other way round', () => {
    const plan = resolveBookPlan({ columns: 2, rows: 5, heightUnits: 3 });
    const bed = { x: 240, y: 150 };
    const layout = planBookPlates(plan, bed);
    expect(layout.fits).toBe(true);
    expect(layout.plates).toHaveLength(2);
    expect(layout.plates.every((plate) => plate.placements[0].quarterTurns === 1)).toBe(true);
    for (const plate of layout.plates) expectCentredAndInside(plan, plate, bed);
  });

  it('says so when a piece is larger than the bed', () => {
    const plan = resolveBookPlan({ columns: 6, rows: 7, heightUnits: 4 });
    const layout = planBookPlates(plan, U1_BED);
    expect(layout.fits).toBe(false);
    expect(layout.plates).toHaveLength(2);
  });

  it('never overlaps two pieces on a shared plate, whatever the book', () => {
    for (let columns = 1; columns <= 4; columns++) {
      for (let rows = 1; rows <= 5; rows++) {
        const plan = resolveBookPlan({ columns, rows, heightUnits: 4 });
        for (const bed of [U1_BED, { x: 180, y: 180 }, { x: 350, y: 320 }]) {
          for (const plate of planBookPlates(plan, bed).plates) {
            const rects = plate.placements.map((placement) => placedRect(plan, placement));
            if (rects.length === 2) expect(overlap(rects[0], rects[1])).toBe(false);
          }
        }
      }
    }
  });
});
