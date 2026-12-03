// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clone, getBounds, rotate, translate, unwrap, withScope } from 'brepjs';
import type { Shape3D } from 'brepjs';
import {
  BOOK_COVER_THICKNESS_MM,
  BOOK_HINGE_AXIS_Z_MM,
  BOOK_HINGE_KNUCKLE_RADIUS_MM,
} from '@/shared/constants/bookFit';
import { initBrepjs } from '../__kernel-tests__/wasmInit';
import { exportMeshStats, sharedVolumeMm3, volumeMm3 } from '../__kernel-tests__/solidProbes';
import { buildHingedLeaf, coneHingeLengthMm, layoutConeHinge } from './coneHinge';
import type { ConeHingeSpec, HingeLeafSpec, HingeSide } from './coneHinge';

const LEAF_WIDTH = 16;
const INSET = 2;
const TOUCH_MM3 = 1e-4;

function hingeAt(clearanceMm: number): ConeHingeSpec {
  return { yStart: INSET, knuckleLengths: [6, 8, 6], clearanceMm };
}

function leafFor(hinge: ConeHingeSpec, side: HingeSide): HingeLeafSpec {
  return {
    side,
    thicknessMm: BOOK_COVER_THICKNESS_MM,
    widthFromAxisMm: LEAF_WIDTH,
    yLo: 0,
    yHi: 2 * INSET + coneHingeLengthMm(hinge),
  };
}

function build(hinge: ConeHingeSpec, side: HingeSide): Shape3D {
  return withScope((scope) => unwrap(clone(buildHingedLeaf(scope, [hinge], leafFor(hinge, side)))));
}

/** The lid turned up from its printed pose, 90 being the closed book. */
function turned(lid: Shape3D, deg: number): Shape3D {
  return rotate(lid, -deg, { axis: [0, 1, 0], at: [0, 0, BOOK_HINGE_AXIS_Z_MM] });
}

function sharedAfter(spine: Shape3D, moved: Shape3D): number {
  try {
    return sharedVolumeMm3(spine, moved);
  } finally {
    moved.delete();
  }
}

beforeAll(async () => {
  await initBrepjs();
}, 60000);

describe.each([0.2, 0.4])('cone hinge at %s mm clearance', (clearanceMm) => {
  const hinge = hingeAt(clearanceMm);
  let lid: Shape3D;
  let spine: Shape3D;

  beforeAll(() => {
    lid = build(hinge, 'lid');
    spine = build(hinge, 'spine');
  });
  afterAll(() => {
    lid.delete();
    spine.delete();
  });

  it('builds two leaves that rest on the bed inside their envelope', () => {
    const top = BOOK_HINGE_AXIS_Z_MM + BOOK_HINGE_KNUCKLE_RADIUS_MM;
    const lidBounds = getBounds(lid);
    const spineBounds = getBounds(spine);
    for (const b of [lidBounds, spineBounds]) {
      expect(b.zMin).toBeCloseTo(0, 6);
      expect(b.zMax).toBeCloseTo(top, 3);
    }
    expect(lidBounds.xMin).toBeCloseTo(-BOOK_HINGE_AXIS_Z_MM, 6);
    expect(lidBounds.xMax).toBeCloseTo(LEAF_WIDTH, 6);
    expect(spineBounds.xMin).toBeCloseTo(-LEAF_WIDTH, 6);
    expect(spineBounds.xMax).toBeCloseTo(BOOK_HINGE_AXIS_Z_MM, 6);
  });

  it('meshes to closed, outward-wound surfaces', () => {
    for (const solid of [lid, spine]) {
      const stats = exportMeshStats(solid);
      expect(stats.hasNonFinite).toBe(false);
      expect(stats.boundaryEdges).toBe(0);
      expect(stats.nonManifoldEdges).toBe(0);
      expect(stats.misorientedEdges).toBe(0);
      expect(stats.signedVolumeMm3).toBeCloseTo(volumeMm3(solid), 0);
    }
  });

  it('prints with the two leaves apart', () => {
    expect(sharedVolumeMm3(spine, lid)).toBeLessThan(TOUCH_MM3);
  });

  it('turns from flat to closed without touching', () => {
    for (let deg = 5; deg <= 90; deg += 5) {
      expect(sharedAfter(spine, turned(lid, deg)), `at ${deg}°`).toBeLessThan(TOUCH_MM3);
    }
  });

  it('has the stated clearance along the axis, and no more', () => {
    for (const direction of [1, -1]) {
      const inside = translate(lid, [0, direction * clearanceMm * 0.9, 0]);
      expect(sharedAfter(spine, inside)).toBeLessThan(TOUCH_MM3);
      const past = translate(lid, [0, direction * (clearanceMm + 0.05), 0]);
      expect(sharedAfter(spine, past)).toBeGreaterThan(TOUCH_MM3);
    }
  });

  it('has the stated clearance square to the pins, and no more', () => {
    // A pin flank stands 45° to the axis, so a sideways move closes the gap at 1/√2 of its length.
    const reach = clearanceMm * Math.SQRT2;
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
    ]) {
      const inside = translate(lid, [dx * reach * 0.9, 0, dz * reach * 0.9]);
      expect(sharedAfter(spine, inside), `inside ${dx},${dz}`).toBeLessThan(TOUCH_MM3);
      const past = translate(lid, [dx * (reach + 0.05), 0, dz * (reach + 0.05)]);
      expect(sharedAfter(spine, past), `past ${dx},${dz}`).toBeGreaterThan(TOUCH_MM3);
    }
  });

  it('holds the leaves together at every angle', () => {
    for (const deg of [0, 45, 90]) {
      const posed = turned(lid, deg);
      try {
        for (const pull of [
          [1.5, 0, 0],
          [-1.5, 0, 0],
          [0, 0, 1.5],
        ] as const) {
          const pulled = translate(posed, [pull[0], pull[1], pull[2]]);
          expect(sharedAfter(spine, pulled), `${deg}° pulled ${pull.join(',')}`).toBeGreaterThan(
            TOUCH_MM3
          );
        }
      } finally {
        posed.delete();
      }
    }
  });
});

describe('cone hinge layout', () => {
  it('alternates lid and spine knuckles a clearance apart', () => {
    const knuckles = layoutConeHinge({ yStart: 5, knuckleLengths: [6, 8, 6], clearanceMm: 0.3 });
    expect(knuckles.map((k) => [k.side, k.y0, k.y1])).toEqual([
      ['lid', 5, 11],
      ['spine', 11.3, 19.3],
      ['lid', 19.6, 25.6],
    ]);
    expect(coneHingeLengthMm({ yStart: 5, knuckleLengths: [6, 8, 6], clearanceMm: 0.3 })).toBe(
      20.6
    );
  });

  it.each([
    ['an even knuckle count', { knuckleLengths: [6, 8, 6, 8] }],
    ['a single knuckle', { knuckleLengths: [6] }],
    ['a lid knuckle too short to root a pin', { knuckleLengths: [1, 8, 6] }],
    ['a spine knuckle too short for two sockets', { knuckleLengths: [6, 3, 6] }],
    ['no clearance', { clearanceMm: 0 }],
    ['a clearance the pin cannot span', { clearanceMm: 1.2 }],
  ])('rejects %s', (_name, change) => {
    expect(() => layoutConeHinge({ ...hingeAt(0.3), ...change })).toThrow(/cone hinge/);
  });

  it('rejects a leaf that does not pass the hinge ends', () => {
    const hinge = hingeAt(0.3);
    expect(() =>
      withScope((scope) => buildHingedLeaf(scope, [hinge], { ...leafFor(hinge, 'lid'), yLo: 1.5 }))
    ).toThrow(/inside the leaf/);
  });
});
