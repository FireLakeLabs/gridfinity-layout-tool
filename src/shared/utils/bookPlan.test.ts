import { describe, expect, it } from 'vitest';
import {
  BOOK_HINGE_AXIS_Z_MM,
  BOOK_HINGE_KNUCKLE_RADIUS_MM,
  BOOK_HINGE_LEAF_EDGE_MM,
  BOOK_HINGE_PIN_DIAMETER_MM,
  BOOK_HINGE_PIN_SEAT_LENGTH_MM,
  BOOK_MAGNET_SIZES,
  DEFAULT_BOOK_FIT_PROFILE,
} from '@/shared/constants/bookFit';
import {
  BOOK_LID_PANEL_DEPTH_MM,
  BOOK_MAGNET_INNER_SKIN_MM,
  BOOK_MAGNET_OUTER_SKIN_MM,
  BOOK_PAPER_WALL_MM,
} from '@/shared/constants/bookShell';
import {
  BOOK_COLUMNS_RANGE,
  BOOK_HEIGHT_UNITS_RANGE,
  BOOK_ROWS_RANGE,
  DEFAULT_BOOK_STRUCTURE,
} from '@/shared/types/book';
import type { BookStructure } from '@/shared/types/book';
import { bookPrintFootprints, resolveBookPlan } from './bookPlan';
import { normalizeBookStructure } from './bookSettings';

function everyStructure(): BookStructure[] {
  const all: BookStructure[] = [];
  for (let columns = BOOK_COLUMNS_RANGE.min; columns <= BOOK_COLUMNS_RANGE.max; columns++) {
    for (let rows = BOOK_ROWS_RANGE.min; rows <= BOOK_ROWS_RANGE.max; rows++) {
      for (const heightUnits of [BOOK_HEIGHT_UNITS_RANGE.min, 5, BOOK_HEIGHT_UNITS_RANGE.max]) {
        for (const magnet of BOOK_MAGNET_SIZES) {
          all.push({ ...DEFAULT_BOOK_STRUCTURE, columns, rows, heightUnits, magnetId: magnet.id });
        }
      }
    }
  }
  return all;
}

describe('resolveBookPlan', () => {
  it('sizes the first book: 2x3 cells, 4U', () => {
    const plan = resolveBookPlan();
    expect(plan.structure).toEqual(DEFAULT_BOOK_STRUCTURE);
    expect(plan.closedSizeMm.x).toBeCloseTo(100.8, 6);
    expect(plan.closedSizeMm.y).toBeCloseTo(135.3, 6);
    expect(plan.closedSizeMm.z).toBeCloseTo(42.1, 6);
    expect(plan.cells).toHaveLength(6);
    expect(plan.cells[0]).toEqual({ x: -21, y: -42 });
    expect(plan.hinge.knuckleLengths).toHaveLength(7);
    expect(plan.hinge.boreDiameterMm).toBeCloseTo(1.9, 9);
    expect(plan.hinge.pinLengthMm).toBeCloseTo(135.3, 6);
    expect(plan.spineSpanMm).toBeCloseTo(37.3, 6);
    expect(plan.magnets.centers).toHaveLength(2);
  });

  it('stacks a bin with its lip, a pad gap and the lid panel under the front cover', () => {
    const plan = resolveBookPlan({ heightUnits: 5 });
    const { z, fit } = plan;
    expect(z.pocketFloor).toBe(plan.coverThicknessMm);
    expect(z.gridTop - z.pocketFloor).toBeCloseTo(4.65, 9);
    expect(z.binTop - z.pocketFloor).toBeCloseTo(5 * 7 + 4.4, 9);
    expect(z.panelBottom - z.binTop).toBeCloseTo(fit.padGapMm, 9);
    expect(z.wallTop - z.panelBottom).toBeCloseTo(BOOK_LID_PANEL_DEPTH_MM, 9);
    expect(z.top - z.wallTop).toBeCloseTo(plan.coverThicknessMm, 9);
  });

  it('grows by one cell or one unit at a time', () => {
    const base = resolveBookPlan();
    expect(resolveBookPlan({ columns: 3 }).closedSizeMm.x - base.closedSizeMm.x).toBeCloseTo(42, 9);
    expect(resolveBookPlan({ rows: 4 }).closedSizeMm.y - base.closedSizeMm.y).toBeCloseTo(42, 9);
    expect(resolveBookPlan({ heightUnits: 5 }).closedSizeMm.z - base.closedSizeMm.z).toBeCloseTo(
      7,
      9
    );
  });

  it('thickens the fore-edge wall to hold a wider magnet', () => {
    const small = resolveBookPlan({ magnetId: '4x3' });
    const large = resolveBookPlan({ magnetId: '6x3' });
    expect(large.closedSizeMm.x - small.closedSizeMm.x).toBeCloseTo(2, 9);
    expect(large.interior).toEqual(small.interior);
    expect(large.magnets.pocketDepthMm).toBeCloseTo(3.2, 9);
    expect(resolveBookPlan({ magnetId: '6x2' }).magnets.pocketDepthMm).toBeCloseTo(2.2, 9);
  });

  it.each(BOOK_MAGNET_SIZES)('keeps the texture below the $id closure bores', ({ id }) => {
    const jacket = { ...DEFAULT_BOOK_STRUCTURE.jacket, pageTexture: true };
    const plan = resolveBookPlan({ magnetId: id, jacket });
    const { levels, depth } = plan.jacket.pages;
    expect(levels.length).toBeGreaterThan(0);
    expect(Math.max(...levels) + depth).toBeLessThanOrEqual(
      plan.z.wallTop - plan.magnets.pocketDepthMm
    );
  });

  it('takes its clearances from the fit profile', () => {
    const loose = resolveBookPlan(DEFAULT_BOOK_STRUCTURE, {
      ...DEFAULT_BOOK_FIT_PROFILE,
      knuckleGapMm: 0.3,
      pinBoreExtraMm: 0.5,
      lidClearanceMm: 0.5,
      padGapMm: 1,
    });
    const tight = resolveBookPlan();
    expect(loose.hinge.knuckleGapMm).toBe(0.3);
    expect(loose.hinge.boreDiameterMm).toBeCloseTo(BOOK_HINGE_PIN_DIAMETER_MM + 0.5, 9);
    expect(loose.panel.xMin - loose.interior.xMin).toBeCloseTo(0.5, 9);
    expect(loose.closedSizeMm.z - tight.closedSizeMm.z).toBeCloseTo(0.5, 9);
  });

  it('clamps a structure into range and falls back to the default magnet', () => {
    expect(
      normalizeBookStructure({ columns: 0, rows: 99, heightUnits: 2.6, magnetId: 'none' })
    ).toEqual({
      ...DEFAULT_BOOK_STRUCTURE,
      columns: BOOK_COLUMNS_RANGE.min,
      rows: BOOK_ROWS_RANGE.max,
      heightUnits: 3,
      magnetId: BOOK_MAGNET_SIZES[0].id,
    });
    expect(normalizeBookStructure({ columns: Number.NaN })).toEqual({
      ...DEFAULT_BOOK_STRUCTURE,
      columns: BOOK_COLUMNS_RANGE.min,
    });
    expect(normalizeBookStructure({})).toEqual(DEFAULT_BOOK_STRUCTURE);
  });

  it('prints the first book as three pieces that share one Snapmaker U1 plate', () => {
    const plan = resolveBookPlan();
    const { base, spine, lid } = bookPrintFootprints(plan);
    const widths = [base, spine, lid].map((rect) => rect.xMax - rect.xMin);
    expect(widths[0] + widths[1] + widths[2] + 2 * 6).toBeLessThan(270 - 10);
    for (const rect of [base, spine, lid]) {
      expect(rect.yMax - rect.yMin).toBeCloseTo(plan.closedSizeMm.y, 9);
    }
    // Each cover is as wide as the book, and the spine as wide as the book is thick.
    expect(widths[0]).toBeCloseTo(plan.closedSizeMm.x, 9);
    expect(widths[2]).toBeCloseTo(plan.closedSizeMm.x, 9);
    expect(widths[1]).toBeCloseTo(plan.closedSizeMm.z, 9);
    expect(lid.xMin).toBeCloseTo(-BOOK_HINGE_AXIS_Z_MM, 9);
  });
});

describe.each(everyStructure())(
  'a $columns x $rows book, $heightUnits U, $magnetId magnets',
  (structure) => {
    const plan = resolveBookPlan(structure);

    it('nests grid, cavity, walls and covers', () => {
      const { grid, interior, pageBlock, cover } = plan;
      for (const [inner, outer] of [
        [grid, interior],
        [interior, pageBlock],
        [pageBlock, cover],
      ] as const) {
        expect(outer.xMin).toBeLessThan(inner.xMin);
        expect(outer.xMax).toBeGreaterThan(inner.xMax);
        expect(outer.yMin).toBeLessThan(inner.yMin);
        expect(outer.yMax).toBeGreaterThan(inner.yMax);
      }
      expect(plan.cells).toHaveLength(structure.columns * structure.rows);
      expect(interior.xMin - pageBlock.xMin).toBeCloseTo(BOOK_PAPER_WALL_MM, 9);
    });

    it('runs an odd count of equal knuckles the whole length of the covers', () => {
      const { knuckleLengths, knuckleGapMm, yStart } = plan.hinge;
      expect(knuckleLengths.length % 2).toBe(1);
      expect(knuckleLengths.length).toBeGreaterThanOrEqual(3);
      expect(Math.max(...knuckleLengths) - Math.min(...knuckleLengths)).toBeLessThan(1e-9);
      // A cover's last knuckle holds the pin's seat with a plain bore before it.
      expect(Math.min(...knuckleLengths)).toBeGreaterThan(BOOK_HINGE_PIN_SEAT_LENGTH_MM + 2);
      const length =
        knuckleLengths.reduce((sum, k) => sum + k, 0) + (knuckleLengths.length - 1) * knuckleGapMm;
      expect(yStart).toBe(plan.cover.yMin);
      expect(yStart + length).toBeCloseTo(plan.cover.yMax, 9);
      expect(plan.hinge.pinLengthMm).toBeCloseTo(length, 9);
    });

    it('stands the spine flush with both covers and clear of the page block', () => {
      const { hinge, cover, pageBlock, z } = plan;
      // An axis this far in puts the spine's outer face in the plane of the covers' spine edge.
      expect(hinge.axisX - cover.xMin).toBeCloseTo(BOOK_HINGE_AXIS_Z_MM, 9);
      expect(hinge.backAxisZ).toBeCloseTo(BOOK_HINGE_AXIS_Z_MM, 9);
      expect(z.top - hinge.frontAxisZ).toBeCloseTo(BOOK_HINGE_AXIS_Z_MM, 9);
      expect(plan.spineSpanMm).toBeCloseTo(hinge.frontAxisZ - hinge.backAxisZ, 9);
      expect(plan.coverLeafMm).toBeCloseTo(cover.xMax - hinge.axisX, 9);
      // The wall starts where the back cover's leaf does, past the turning knuckles.
      expect(pageBlock.xMin - hinge.axisX).toBeCloseTo(BOOK_HINGE_LEAF_EDGE_MM, 9);
      expect(pageBlock.xMin - hinge.axisX).toBeGreaterThan(BOOK_HINGE_KNUCKLE_RADIUS_MM);
      expect(pageBlock.xMin).toBeGreaterThan(cover.xMin + plan.coverThicknessMm);
    });

    it('leaves a skin either side of each magnet bore', () => {
      const { magnets, pageBlock, interior } = plan;
      for (const center of magnets.centers) {
        const radius = magnets.boreDiameterMm / 2;
        expect(pageBlock.xMax - (center.x + radius)).toBeCloseTo(BOOK_MAGNET_OUTER_SKIN_MM, 9);
        expect(center.x - radius - interior.xMax).toBeGreaterThanOrEqual(
          BOOK_MAGNET_INNER_SKIN_MM - 1e-9
        );
        expect(Math.abs(center.y) + radius).toBeLessThan(pageBlock.yMax - 1);
      }
      expect(magnets.pocketDepthMm).toBeLessThan(plan.coverThicknessMm - 0.6);
    });

    it('swings the lid panel past the fore-edge wall inside its clearance', () => {
      // The panel's far lower edge turns about the lid's hinge axis, and reaches
      // furthest from it as it passes the axis's own height.
      const reach = plan.panel.xMax - plan.hinge.axisX;
      const drop = plan.hinge.frontAxisZ - plan.z.panelBottom;
      const swept = Math.hypot(reach, drop);
      expect(swept).toBeLessThan(plan.interior.xMax - plan.hinge.axisX - 0.1);
    });
  }
);
