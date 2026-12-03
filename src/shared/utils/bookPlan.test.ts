import { describe, expect, it } from 'vitest';
import {
  BOOK_DOVETAIL_DEPTH_MM,
  BOOK_DOVETAIL_FLANK_DEG,
  BOOK_DOVETAIL_NECK_WIDTH_MM,
  BOOK_HINGE_LEAF_EDGE_MM,
  BOOK_MAGNET_SIZES,
  DEFAULT_BOOK_FIT_PROFILE,
} from '@/shared/constants/bookFit';
import {
  BOOK_LID_PANEL_DEPTH_MM,
  BOOK_MAGNET_INNER_SKIN_MM,
  BOOK_MAGNET_OUTER_SKIN_MM,
  BOOK_PAPER_WALL_MM,
  BOOK_SNAP_ARM_WIDTH_MM,
  BOOK_SNAP_MAX_STRAIN,
  BOOK_SNAP_SLIT_MM,
} from '@/shared/constants/bookShell';
import {
  BOOK_COLUMNS_RANGE,
  BOOK_HEIGHT_UNITS_RANGE,
  BOOK_ROWS_RANGE,
  DEFAULT_BOOK_STRUCTURE,
} from '@/shared/types/book';
import type { BookStructure } from '@/shared/types/book';
import { bookPrintFootprints, normalizeBookStructure, resolveBookPlan } from './bookPlan';

function everyStructure(): BookStructure[] {
  const all: BookStructure[] = [];
  for (let columns = BOOK_COLUMNS_RANGE.min; columns <= BOOK_COLUMNS_RANGE.max; columns++) {
    for (let rows = BOOK_ROWS_RANGE.min; rows <= BOOK_ROWS_RANGE.max; rows++) {
      for (const heightUnits of [BOOK_HEIGHT_UNITS_RANGE.min, 5, BOOK_HEIGHT_UNITS_RANGE.max]) {
        for (const magnet of BOOK_MAGNET_SIZES) {
          all.push({ columns, rows, heightUnits, magnetId: magnet.id });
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
    expect(plan.closedSizeMm.x).toBeCloseTo(98.9, 6);
    expect(plan.closedSizeMm.y).toBeCloseTo(135.3, 6);
    expect(plan.closedSizeMm.z).toBeCloseTo(42.1, 6);
    expect(plan.cells).toHaveLength(6);
    expect(plan.cells[0]).toEqual({ x: -21, y: -42 });
    expect(plan.hinge.knuckleLengths).toHaveLength(7);
    expect(plan.rails.ys).toHaveLength(3);
    expect(plan.snaps.ys).toHaveLength(2);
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

  it('takes its clearances from the fit profile', () => {
    const loose = resolveBookPlan(DEFAULT_BOOK_STRUCTURE, {
      ...DEFAULT_BOOK_FIT_PROFILE,
      hingeClearanceMm: 0.3,
      lidClearanceMm: 0.5,
      padGapMm: 1,
    });
    const tight = resolveBookPlan();
    expect(loose.hinge.clearanceMm).toBe(0.3);
    expect(loose.panel.xMin - loose.interior.xMin).toBeCloseTo(0.5, 9);
    expect(loose.closedSizeMm.z - tight.closedSizeMm.z).toBeCloseTo(0.5, 9);
  });

  it('clamps a structure into range and falls back to the default magnet', () => {
    expect(
      normalizeBookStructure({ columns: 0, rows: 99, heightUnits: 2.6, magnetId: 'none' })
    ).toEqual({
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

  it('lays the first book out on one Snapmaker U1 plate', () => {
    const { base, lidAndSpine } = bookPrintFootprints(resolveBookPlan());
    const width = lidAndSpine.xMax - lidAndSpine.xMin + 6 + (base.xMax - base.xMin);
    expect(width).toBeLessThan(270 - 20);
    expect(lidAndSpine.yMax - lidAndSpine.yMin).toBeCloseTo(135.3, 6);
    expect(lidAndSpine.xMin).toBeLessThan(-BOOK_HINGE_LEAF_EDGE_MM);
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

    it('fills the hinge span with an odd run of equal knuckles', () => {
      const { knuckleLengths, clearanceMm, yStart } = plan.hinge;
      expect(knuckleLengths.length % 2).toBe(1);
      expect(knuckleLengths.length).toBeGreaterThanOrEqual(3);
      // A spine knuckle has a cone socket in each face and solid between them.
      expect(Math.min(...knuckleLengths)).toBeGreaterThan(3.7);
      const length =
        knuckleLengths.reduce((sum, k) => sum + k, 0) + (knuckleLengths.length - 1) * clearanceMm;
      expect(yStart + length).toBeCloseTo(-yStart, 9);
      expect(yStart).toBeGreaterThan(-plan.cover.yMax);
    });

    it('keeps rails and snap arms apart along the spine wall', () => {
      const { rails, snaps, pageBlock } = plan;
      expect(rails.ys.length).toBe(snaps.ys.length + 1);
      const flank = (BOOK_DOVETAIL_FLANK_DEG * Math.PI) / 180;
      const railHalf = BOOK_DOVETAIL_NECK_WIDTH_MM / 2 + BOOK_DOVETAIL_DEPTH_MM / Math.tan(flank);
      const armHalf = BOOK_SNAP_ARM_WIDTH_MM / 2 + BOOK_SNAP_SLIT_MM;
      for (const rail of rails.ys) {
        expect(rail - railHalf).toBeGreaterThan(pageBlock.yMin + BOOK_PAPER_WALL_MM);
        expect(rail + railHalf).toBeLessThan(pageBlock.yMax - BOOK_PAPER_WALL_MM);
        for (const snap of snaps.ys) {
          expect(Math.abs(rail - snap) - railHalf - armHalf).toBeGreaterThan(1);
        }
      }
      expect(rails.topZ - rails.bottomZ).toBeGreaterThan(15);
    });

    it('bends a snap arm no further than PLA takes across its layers', () => {
      expect(plan.snaps.strain).toBeLessThan(BOOK_SNAP_MAX_STRAIN);
      expect(plan.snaps.rootZ).toBeGreaterThan(plan.z.gridTop);
      expect(plan.snaps.catchZ).toBeLessThan(plan.rails.topZ + 4);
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
      // The panel's far lower edge turns about the hinge axis, and reaches
      // furthest from it as it passes the axis's own height.
      const reach = plan.panel.xMax - plan.hinge.axisX;
      const drop = plan.hinge.axisZ - plan.z.panelBottom;
      const swept = Math.hypot(reach, drop);
      expect(swept).toBeLessThan(plan.interior.xMax - plan.hinge.axisX - 0.1);
    });
  }
);
