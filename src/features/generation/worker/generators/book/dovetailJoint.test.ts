// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clone, cut, getBounds, rotate, translate, unwrap, withScope } from 'brepjs';
import type { Shape3D, ValidSolid } from 'brepjs';
import {
  BOOK_COVER_THICKNESS_MM,
  BOOK_DOVETAIL_DEPTH_MM,
  BOOK_DOVETAIL_NECK_WIDTH_MM,
} from '@/shared/constants/bookFit';
import { initBrepjs } from '../__kernel-tests__/wasmInit';
import { exportMeshStats, sharedVolumeMm3, volumeMm3 } from '../__kernel-tests__/solidProbes';
import { sketch } from '../meshUtils';
import {
  buildDovetailGrooveCutter,
  dovetailGrooveDepthMm,
  dovetailRailSection,
  dovetailTipWidthMm,
} from './dovetailJoint';
import { boxBetween, polygon } from './solids';

const T = BOOK_COVER_THICKNESS_MM;
const HOST_HALF_WIDTH = 8;
const HOST_LENGTH = 30;
const RAIL_LENGTH = 20;
const TOUCH_MM3 = 1e-4;
const SIN_FLANK = Math.sin(Math.PI / 3);

function grooved(clearanceMm: number): Shape3D {
  return withScope((scope) => {
    const host = scope.register(
      boxBetween([-HOST_HALF_WIDTH, 0, 0], [HOST_HALF_WIDTH, HOST_LENGTH, T])
    );
    const cutter = buildDovetailGrooveCutter(scope, {
      centerX: 0,
      topZ: T,
      yLo: 0,
      yHi: HOST_LENGTH,
      clearanceMm,
    });
    return unwrap(clone(unwrap(cut(host as ValidSolid, cutter as ValidSolid))));
  });
}

/**
 * The nominal rail lying in a groove on x = 0, with a block above it. `lift`
 * raises the block's face off the host's top face, so the two never share a plane.
 */
function rail(lift: number): Shape3D {
  const section = dovetailRailSection();
  const outline = polygon([
    [-HOST_HALF_WIDTH, 3],
    [-HOST_HALF_WIDTH, 0],
    ...section.map(([across, out]): [number, number] => [across, -out]),
    [HOST_HALF_WIDTH, 0],
    [HOST_HALF_WIDTH, 3],
  ]);
  const upright = sketch(outline, 'XY', 0).extrude(RAIL_LENGTH);
  // Standing the plan profile up: +90 about X sends the profile's y to z and its extrusion to −y.
  const lying = rotate(upright, 90, { axis: [1, 0, 0] });
  upright.delete();
  const placed = translate(lying, [0, 5 + RAIL_LENGTH, T + lift]);
  lying.delete();
  return placed;
}

function sharedAfter(host: Shape3D, moved: Shape3D): number {
  try {
    return sharedVolumeMm3(host, moved);
  } finally {
    moved.delete();
  }
}

beforeAll(async () => {
  await initBrepjs();
}, 60000);

describe('dovetail section', () => {
  it('widens from the neck to the tip at 60°', () => {
    expect(dovetailTipWidthMm()).toBeCloseTo(
      BOOK_DOVETAIL_NECK_WIDTH_MM + (2 * BOOK_DOVETAIL_DEPTH_MM) / Math.tan(Math.PI / 3),
      9
    );
    expect(dovetailRailSection()[0]).toEqual([-BOOK_DOVETAIL_NECK_WIDTH_MM / 2, 0]);
  });
});

describe.each([0.1, 0.3])('dovetail groove at %s mm clearance', (clearanceMm) => {
  let host: Shape3D;
  // Lifting the rail by half the clearance leaves three quarters of it on the flanks.
  const lift = clearanceMm / 2;

  beforeAll(() => {
    host = grooved(clearanceMm);
  });
  afterAll(() => {
    host.delete();
  });

  it('cuts a groove of the stated depth, open at both ends', () => {
    const blank = 2 * HOST_HALF_WIDTH * HOST_LENGTH * T;
    const depth = dovetailGrooveDepthMm(clearanceMm);
    const mouth = BOOK_DOVETAIL_NECK_WIDTH_MM + (2 * clearanceMm) / SIN_FLANK;
    const floor = mouth + (2 * depth) / Math.tan(Math.PI / 3);
    expect(blank - volumeMm3(host)).toBeCloseTo(((mouth + floor) / 2) * depth * HOST_LENGTH, 4);
    const bounds = getBounds(host);
    expect(bounds.zMax).toBeCloseTo(T, 6);
    expect(bounds.zMin).toBeCloseTo(0, 6);
    const stats = exportMeshStats(host);
    expect(stats.boundaryEdges).toBe(0);
    expect(stats.nonManifoldEdges).toBe(0);
    expect(stats.misorientedEdges).toBe(0);
    expect(stats.signedVolumeMm3).toBeCloseTo(volumeMm3(host), 2);
  });

  it('holds the nominal rail clear, anywhere along its run', () => {
    expect(sharedAfter(host, rail(lift))).toBeLessThan(TOUCH_MM3);
    const slid = rail(lift);
    expect(sharedAfter(host, translate(slid, [0, -4, 0]))).toBeLessThan(TOUCH_MM3);
    slid.delete();
  });

  it('gives the rail the stated side play, and no more', () => {
    // Raised by `lift`, the flank gap is clearance − lift / 2, and it closes at sin 60° per mm of side shift.
    const reach = (clearanceMm - lift / 2) / SIN_FLANK;
    for (const direction of [1, -1]) {
      const seated = rail(lift);
      const inside = translate(seated, [direction * reach * 0.9, 0, 0]);
      expect(sharedAfter(host, inside)).toBeLessThan(TOUCH_MM3);
      const past = translate(seated, [direction * (reach + 0.05), 0, 0]);
      expect(sharedAfter(host, past)).toBeGreaterThan(TOUCH_MM3);
      seated.delete();
    }
  });

  it('will not let the rail lift out', () => {
    expect(sharedAfter(host, rail(lift + 1))).toBeGreaterThan(TOUCH_MM3);
  });
});

describe('dovetail groove cutter', () => {
  it.each([
    ['a negative clearance', { clearanceMm: -0.1 }],
    ['no length', { yHi: 0 }],
  ])('rejects %s', (_name, change) => {
    expect(() =>
      withScope((scope) =>
        buildDovetailGrooveCutter(scope, {
          centerX: 0,
          topZ: T,
          yLo: 0,
          yHi: HOST_LENGTH,
          clearanceMm: 0.2,
          ...change,
        })
      )
    ).toThrow(/dovetail/);
  });
});
