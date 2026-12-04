// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { cylinder, getBounds, rotate, translate, withScope } from 'brepjs';
import type { DisposalScope, Shape3D } from 'brepjs';
import {
  BOOK_COVER_THICKNESS_MM,
  BOOK_HINGE_AXIS_Z_MM,
  BOOK_HINGE_KNUCKLE_RADIUS_MM,
  BOOK_HINGE_LEAF_EDGE_MM,
  BOOK_HINGE_PIN_DIAMETER_MM,
  BOOK_HINGE_PIN_SEAT_END_DIAMETER_MM,
  BOOK_HINGE_PIN_SEAT_LENGTH_MM,
  DEFAULT_BOOK_FIT_PROFILE,
} from '@/shared/constants/bookFit';
import { BOOK_COVER_CORNER_RADIUS_MM } from '@/shared/constants/bookShell';
import { exportMeshStats, sharedVolumeMm3, volumeMm3 } from '../__kernel-tests__/solidProbes';
import { initBrepjs } from '../__kernel-tests__/wasmInit';
import { buildHingedPlate, layoutPinHinge, pinHingeLengthMm } from './pinHinge';
import type { HingedPlateSpec, KnuckleOwner, PinHingeSpec } from './pinHinge';
import { boxBetween } from './solids';

const TOUCH_MM3 = 1e-4;
const T = BOOK_COVER_THICKNESS_MM;
const AXIS_Z = BOOK_HINGE_AXIS_Z_MM;
const EDGE = BOOK_HINGE_LEAF_EDGE_MM;
const WIDTH = 20;

const HINGE: PinHingeSpec = {
  yStart: 0,
  knuckleLengths: [12, 12, 12],
  gapMm: 0.2,
  boreDiameterMm: BOOK_HINGE_PIN_DIAMETER_MM + DEFAULT_BOOK_FIT_PROFILE.pinBoreExtraMm,
};
const LENGTH = pinHingeLengthMm(HINGE);

function leafSpec(owner: KnuckleOwner, overrides: Partial<HingedPlateSpec> = {}): HingedPlateSpec {
  return {
    thicknessMm: T,
    yLo: 0,
    yHi: LENGTH,
    left: { axisX: 0, owner, hinge: HINGE, pinEntry: 1 },
    right: { x: WIDTH, cornerRadiusMm: BOOK_COVER_CORNER_RADIUS_MM },
    roundInnerLeafEdge: true,
    ...overrides,
  };
}

/** A pin or a wire lying on the hinge axis, from `y0` to `y1`. */
function rod(scope: DisposalScope, diameterMm: number, y0: number, y1: number): Shape3D {
  return scope.register(
    cylinder(diameterMm / 2, y1 - y0, { at: [0, y0, AXIS_Z], axis: [0, 1, 0] })
  );
}

function probe(
  scope: DisposalScope,
  x: readonly [number, number],
  y: readonly [number, number],
  z: readonly [number, number]
): Shape3D {
  return scope.register(boxBetween([x[0], y[0], z[0]], [x[1], y[1], z[1]]));
}

function expectClosed(solid: Shape3D): void {
  expect(exportMeshStats(solid)).toMatchObject({
    boundaryEdges: 0,
    nonManifoldEdges: 0,
    misorientedEdges: 0,
    hasNonFinite: false,
  });
}

beforeAll(async () => {
  await initBrepjs();
}, 60000);

describe('layoutPinHinge', () => {
  it('alternates knuckles from a cover’s, a gap apart', () => {
    const knuckles = layoutPinHinge({ ...HINGE, yStart: -5 });
    expect(knuckles.map((k) => k.owner)).toEqual(['cover', 'spine', 'cover']);
    expect(knuckles[0]).toMatchObject({ y0: -5, y1: 7 });
    expect(knuckles[1].y0).toBeCloseTo(7.2, 9);
    expect(knuckles[2].y1).toBeCloseTo(-5 + LENGTH, 9);
    expect(LENGTH).toBeCloseTo(36.4, 9);
  });

  it('refuses a hinge a cover could not hold both ends of', () => {
    expect(() => layoutPinHinge({ ...HINGE, knuckleLengths: [12, 12] })).toThrow(/odd count/);
    expect(() => layoutPinHinge({ ...HINGE, knuckleLengths: [12] })).toThrow(/odd count/);
  });

  it('refuses a knuckle too short for the pin’s seat, a closed gap and a bore too wide', () => {
    const short = BOOK_HINGE_PIN_SEAT_LENGTH_MM + 1;
    expect(() => layoutPinHinge({ ...HINGE, knuckleLengths: [12, short, 12] })).toThrow(/long/);
    expect(() => layoutPinHinge({ ...HINGE, gapMm: 0 })).toThrow(/gap/);
    expect(() => layoutPinHinge({ ...HINGE, boreDiameterMm: 2 * (AXIS_Z - 1) })).toThrow(/bore/);
  });
});

describe('buildHingedPlate', () => {
  it('builds each leaf closed, from its knuckles’ flat to its free edge', () => {
    withScope((scope) => {
      for (const owner of ['cover', 'spine'] as const) {
        const leaf = buildHingedPlate(scope, leafSpec(owner));
        expectClosed(leaf);
        // The kernel pads the bounds of a solid with curved faces by a few microns.
        const bounds = getBounds(leaf);
        expect(bounds.xMin, owner).toBeCloseTo(-AXIS_Z, 1);
        expect(bounds.xMax, owner).toBeCloseTo(WIDTH, 1);
        expect(bounds.yMin, owner).toBeCloseTo(0, 1);
        expect(bounds.yMax, owner).toBeCloseTo(LENGTH, 1);
        expect(bounds.zMin, owner).toBeCloseTo(0, 1);
        expect(bounds.zMax, owner).toBeCloseTo(AXIS_Z + BOOK_HINGE_KNUCKLE_RADIUS_MM, 1);
      }
    });
  });

  it('gives a cover the two end knuckles and the spine the one between', () => {
    withScope((scope) => {
      const cover = buildHingedPlate(scope, leafSpec('cover'));
      const spine = buildHingedPlate(scope, leafSpec('spine'));
      // Across the axis from the plate, where only a knuckle reaches, and clear of the bore.
      const beyond = [-AXIS_Z + 0.2, -1.4] as const;
      const height = [AXIS_Z - 0.5, AXIS_Z + 0.5] as const;
      const end = probe(scope, beyond, [4, 8], height);
      const middle = probe(scope, beyond, [16, 20], height);
      expect(sharedVolumeMm3(cover, end)).toBeCloseTo(volumeMm3(end), 6);
      expect(sharedVolumeMm3(cover, middle)).toBeLessThan(TOUCH_MM3);
      expect(sharedVolumeMm3(spine, middle)).toBeCloseTo(volumeMm3(middle), 6);
      expect(sharedVolumeMm3(spine, end)).toBeLessThan(TOUCH_MM3);
    });
  });

  it('meshes two leaves on one axis and swings them square without touching', () => {
    withScope((scope) => {
      const cover = buildHingedPlate(scope, leafSpec('cover'));
      const spine = buildHingedPlate(scope, leafSpec('spine'));
      // Laid flat the other side of the axis, as the two print side by side.
      const flat = scope.register(rotate(spine, 180, { at: [0, LENGTH / 2, 0], axis: [0, 0, 1] }));
      expect(getBounds(flat).xMin).toBeCloseTo(-WIDTH, 1);
      for (let deg = 0; deg <= 90; deg += 10) {
        const turned = scope.register(rotate(flat, deg, { at: [0, 0, AXIS_Z], axis: [0, 1, 0] }));
        expect(sharedVolumeMm3(cover, turned), `at ${deg}`).toBeLessThan(TOUCH_MM3);
      }
      // Square, the cover's knuckles end flush with the other leaf's outer face.
      const square = scope.register(rotate(flat, 90, { at: [0, 0, AXIS_Z], axis: [0, 1, 0] }));
      const stood = getBounds(square);
      expect(stood.xMin).toBeCloseTo(getBounds(cover).xMin, 1);
      expect(stood.zMax).toBeCloseTo(AXIS_Z + WIDTH, 1);
      // Slid along the axis by more than the gap, the knuckles meet end to end.
      const slid = scope.register(translate(flat, [0, HINGE.gapMm + 0.5, 0]));
      expect(sharedVolumeMm3(cover, slid)).toBeGreaterThan(1);
    });
  });

  it('takes a pin from the mouth as far as the seat, which only a wire passes', () => {
    withScope((scope) => {
      const cover = buildHingedPlate(scope, leafSpec('cover'));
      const spine = buildHingedPlate(scope, leafSpec('spine'));
      const pin = BOOK_HINGE_PIN_DIAMETER_MM;
      const seated = rod(scope, pin, BOOK_HINGE_PIN_SEAT_LENGTH_MM, LENGTH + 1);
      expect(sharedVolumeMm3(cover, seated)).toBeLessThan(TOUCH_MM3);
      expect(sharedVolumeMm3(spine, seated)).toBeLessThan(TOUCH_MM3);
      // Pushed on to the far face it would have to pass the taper.
      const through = rod(scope, pin, -1, LENGTH + 1);
      expect(sharedVolumeMm3(cover, through)).toBeGreaterThan(1);
      expect(sharedVolumeMm3(spine, through)).toBeLessThan(TOUCH_MM3);
      const wire = rod(scope, BOOK_HINGE_PIN_SEAT_END_DIAMETER_MM - 0.1, -1, LENGTH + 1);
      expect(sharedVolumeMm3(cover, wire)).toBeLessThan(TOUCH_MM3);
    });
  });

  it('seats the pin at the other end when it goes in the other way', () => {
    withScope((scope) => {
      const spec = leafSpec('cover');
      const cover = buildHingedPlate(scope, { ...spec, left: { ...spec.left, pinEntry: -1 } });
      expectClosed(cover);
      const pin = BOOK_HINGE_PIN_DIAMETER_MM;
      const seated = rod(scope, pin, -1, LENGTH - BOOK_HINGE_PIN_SEAT_LENGTH_MM);
      expect(sharedVolumeMm3(cover, seated)).toBeLessThan(TOUCH_MM3);
      expect(sharedVolumeMm3(cover, rod(scope, pin, -1, LENGTH + 1))).toBeGreaterThan(1);
    });
  });

  it('rounds the outer and inner edges all round the plate', () => {
    withScope((scope) => {
      const cover = buildHingedPlate(scope, leafSpec('cover'));
      const tip = 0.15;
      const corners: (readonly [string, Shape3D])[] = [];
      for (const [face, z] of [
        ['outer', [0, tip]],
        ['inner', [T - tip, T]],
      ] as const) {
        corners.push(
          [`${face} free edge`, probe(scope, [WIDTH - tip, WIDTH], [15, 20], z)],
          [`${face} tail edge`, probe(scope, [8, 12], [0, tip], z)],
          [`${face} head edge`, probe(scope, [8, 12], [LENGTH - tip, LENGTH], z)]
        );
      }
      // A cover's end knuckle carries the plate's own edge on to the spine.
      corners.push(['knuckle tail edge', probe(scope, [-1.5, -0.5], [0, tip], [0, tip])]);
      for (const [name, corner] of corners) {
        expect(sharedVolumeMm3(cover, corner), name).toBeLessThan(1e-6);
      }
      // A millimetre in, the same faces are whole.
      const inside = probe(scope, [WIDTH - 1 - tip, WIDTH - 1], [15, 20], [0, tip]);
      expect(sharedVolumeMm3(cover, inside)).toBeCloseTo(volumeMm3(inside), 6);
    });
  });

  it('rounds the hinge: the leaf edge beside a knuckle, and each knuckle’s ends', () => {
    withScope((scope) => {
      const tip = 0.1;
      // Between the cover's knuckles, where the other leaf's knuckle turns.
      const gap = [16, 20] as const;
      const outerLeafEdge = (s: DisposalScope): Shape3D =>
        probe(s, [EDGE, EDGE + tip], gap, [0, tip]);
      const innerLeafEdge = (s: DisposalScope): Shape3D =>
        probe(s, [EDGE, EDGE + tip], gap, [T - tip, T]);

      const cover = buildHingedPlate(scope, leafSpec('cover'));
      expect(sharedVolumeMm3(cover, outerLeafEdge(scope))).toBeLessThan(1e-6);
      expect(sharedVolumeMm3(cover, innerLeafEdge(scope))).toBeLessThan(1e-6);
      // The inner end of an end knuckle, on the bed face.
      const knuckleEnd = probe(scope, [-1.5, 1.5], [12 - tip, 12], [0, tip]);
      expect(sharedVolumeMm3(cover, knuckleEnd)).toBeLessThan(1e-6);

      // Where a wall stands on the leaf edge, the inner one stays square.
      const walled = buildHingedPlate(scope, leafSpec('cover', { roundInnerLeafEdge: false }));
      const square = innerLeafEdge(scope);
      expect(sharedVolumeMm3(walled, square)).toBeCloseTo(volumeMm3(square), 6);
      expect(sharedVolumeMm3(walled, outerLeafEdge(scope))).toBeLessThan(1e-6);
      expect(volumeMm3(walled)).toBeGreaterThan(volumeMm3(cover));
    });
  });

  it('carries a hinge on both edges, as a spine does', () => {
    withScope((scope) => {
      const span = 30;
      const spine = buildHingedPlate(scope, {
        thicknessMm: T,
        yLo: 0,
        yHi: LENGTH,
        left: { axisX: -span, owner: 'spine', hinge: HINGE, pinEntry: -1 },
        right: { axisX: 0, owner: 'spine', hinge: HINGE, pinEntry: -1 },
        roundInnerLeafEdge: true,
      });
      expectClosed(spine);
      const bounds = getBounds(spine);
      expect(bounds.xMin).toBeCloseTo(-span - AXIS_Z, 1);
      expect(bounds.xMax).toBeCloseTo(AXIS_Z, 1);
      // A plain bore right through each knuckle.
      for (const axisX of [-span, 0]) {
        const pin = scope.register(
          cylinder(BOOK_HINGE_PIN_DIAMETER_MM / 2, LENGTH + 2, {
            at: [axisX, -1, AXIS_Z],
            axis: [0, 1, 0],
          })
        );
        expect(sharedVolumeMm3(spine, pin)).toBeLessThan(TOUCH_MM3);
      }
    });
  });

  it('refuses a plate its hinge does not fit', () => {
    withScope((scope) => {
      const spec = leafSpec('cover');
      expect(() => buildHingedPlate(scope, { ...spec, thicknessMm: 6 })).toThrow(/thickness/);
      expect(() => buildHingedPlate(scope, { ...spec, right: { ...spec.right, x: 7 } })).toThrow(
        /narrow/
      );
      expect(() => buildHingedPlate(scope, { ...spec, yHi: LENGTH + 4 })).toThrow(/whole length/);
    });
  });
});
