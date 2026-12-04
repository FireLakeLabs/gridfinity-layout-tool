import { beforeAll, describe, expect, it } from 'vitest';
import { getSolids, intersect, isValid, translate, unwrap, withScope } from 'brepjs';
import type { ValidSolid } from 'brepjs';
import { DEFAULT_BOOK_FIT_PROFILE } from '@/shared/constants/bookFit';
import { resolveBookPlan } from '@/shared/utils/bookPlan';
import { initBrepjs } from '../__kernel-tests__/wasmInit';
import { exportMeshStats, sharedVolumeMm3, volumeMm3 } from '../__kernel-tests__/solidProbes';
import { buildBookBase } from './bookBase';
import { buildBookLid, buildBookSpine } from './bookLid';
import { lidInBook, spineInBook } from './bookBox';
import { buildLatchProfile } from './bookLatch';
import { boxBetween } from './solids';

beforeAll(async () => {
  await initBrepjs();
}, 60_000);

describe('printed snap latch', () => {
  it.each([
    { columns: 1, rows: 1, heightUnits: 3, closureMagnets: false, latchClearanceMm: 0.15 },
    { columns: 2, rows: 3, heightUnits: 4, closureMagnets: true, latchClearanceMm: 0.25 },
    {
      columns: 4,
      rows: 5,
      heightUnits: 9,
      closureMagnets: true,
      magnetId: '6x3',
      latchClearanceMm: 0.5,
    },
  ])('seats and retains the lid at $columns × $rows × $heightUnits', (size) => {
    withScope((scope) => {
      const plan = resolveBookPlan({
        ...size,
        snapLatch: true,
        fit: { ...DEFAULT_BOOK_FIT_PROFILE, latchClearanceMm: size.latchClearanceMm },
      });
      const base = buildBookBase(scope, plan);
      const lid = buildBookLid(scope, plan);
      const spine = buildBookSpine(scope, plan);
      for (const solid of [base.pageBlock, lid.cover]) {
        expect(getSolids(solid).map((part) => scope.register(part))).toHaveLength(1);
        const stats = exportMeshStats(solid);
        expect(isValid(solid)).toBe(true);
        expect(stats).toMatchObject({
          boundaryEdges: 0,
          nonManifoldEdges: 0,
          misorientedEdges: 0,
          hasNonFinite: false,
        });
        expect(stats.signedVolumeMm3 / volumeMm3(solid)).toBeCloseTo(1, 2);
      }
      const { latch } = plan;
      if (!latch) throw new Error('Expected latch');
      expect(sharedVolumeMm3(base.pageBlock, base.cover)).toBeLessThan(1e-4);
      const spring = buildLatchProfile(scope, latch.spring);
      const catchRegion = scope.register(
        boxBetween(
          [latch.contactX - plan.hinge.axisX, -latch.catchCut.halfWidth, 0],
          [plan.coverLeafMm + 0.1, latch.catchCut.halfWidth, plan.coverThicknessMm]
        )
      );
      const catchSolid = scope.register(
        unwrap(intersect(lid.cover as ValidSolid, catchRegion as ValidSolid))
      );
      const radius = plan.coverLeafMm;
      // Sample by fore-edge travel while engaging, then sample the free swing to full open.
      const angles = [
        ...[0, 0.4, 0.8, 1.2, 1.6, 2, 2.4, 2.8, 3.2, 3.6, 4].map(
          (lift) => (Math.asin(lift / radius) * 180) / Math.PI
        ),
        10,
        25,
        45,
        65,
        90,
        110,
        135,
        180,
      ];
      let peakContact = 0;
      for (const angle of angles) {
        const cover = scope.register(lidInBook(plan, lid.cover, angle));
        const panel = scope.register(lidInBook(plan, lid.panel, angle));
        const catchInBook = scope.register(lidInBook(plan, catchSolid, angle));
        const spinePose = scope.register(spineInBook(plan, spine, angle));
        const contact = sharedVolumeMm3(spring, catchInBook);
        peakContact = Math.max(peakContact, contact);
        expect(sharedVolumeMm3(base.pageBlock, cover), `cover at ${angle}°`).toBeCloseTo(
          contact,
          5
        );
        for (const [a, b] of [
          [base.cover, cover],
          [base.cover, panel],
          [base.pageBlock, panel],
          [spinePose, cover],
          [spinePose, panel],
          [spinePose, base.cover],
          [spinePose, base.pageBlock],
        ]) {
          expect(sharedVolumeMm3(a, b), `outside catch at ${angle}°`).toBeLessThan(1e-4);
        }
        if (angle === 0 || angle >= 10) expect(contact).toBeLessThan(1e-4);
        if (contact > 1e-4) {
          const released = scope.register(translate(spring, [latch.deflectionMm, 0, 0]));
          expect(sharedVolumeMm3(released, catchInBook), `deflection at ${angle}°`).toBeLessThan(
            1e-4
          );
        }
      }
      expect(peakContact).toBeGreaterThan(0.02);
    });
  });
});
