import { beforeAll, describe, expect, it } from 'vitest';
import { getSolids, isValid, translate, withScope } from 'brepjs';
import { resolveBookPlan } from '@/shared/utils/bookPlan';
import { initBrepjs } from '../__kernel-tests__/wasmInit';
import { exportMeshStats, sharedVolumeMm3, volumeMm3 } from '../__kernel-tests__/solidProbes';
import { buildBookBase } from './bookBase';
import { buildBookLid } from './bookLid';
import { lidInBook } from './bookBox';
import { buildLatchProfile } from './bookLatch';

beforeAll(async () => {
  await initBrepjs();
}, 60_000);

describe('printed snap latch', () => {
  it.each([
    { columns: 1, rows: 1, heightUnits: 3, closureMagnets: false },
    { columns: 2, rows: 3, heightUnits: 4, closureMagnets: true },
    { columns: 4, rows: 5, heightUnits: 9, closureMagnets: true, magnetId: '6x3' },
  ])('seats and retains the lid at $columns × $rows × $heightUnits', (size) => {
    withScope((scope) => {
      const plan = resolveBookPlan({ ...size, snapLatch: true });
      const base = buildBookBase(scope, plan);
      const lid = buildBookLid(scope, plan);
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
      const closed = scope.register(lidInBook(plan, lid.cover));
      expect(sharedVolumeMm3(base.pageBlock, closed)).toBeLessThan(1e-4);
      expect(sharedVolumeMm3(base.cover, closed)).toBeLessThan(1e-4);
      if (!plan.latch) throw new Error('Expected latch');
      const spring = buildLatchProfile(scope, plan.latch.spring);
      const catchBlock = buildLatchProfile(scope, plan.latch.catch);
      const opening = ((180 / Math.PI) * 1.3) / plan.coverLeafMm;
      const blocked = scope.register(lidInBook(plan, spring, opening));
      expect(sharedVolumeMm3(catchBlock, blocked)).toBeGreaterThan(0.02);
      const toothReleased = scope.register(translate(blocked, [1.2, 0, 0]));
      expect(sharedVolumeMm3(catchBlock, toothReleased)).toBeLessThan(1e-4);
      expect(
        sharedVolumeMm3(base.pageBlock, scope.register(lidInBook(plan, lid.cover, 45)))
      ).toBeLessThan(1e-4);
    });
  });
});
