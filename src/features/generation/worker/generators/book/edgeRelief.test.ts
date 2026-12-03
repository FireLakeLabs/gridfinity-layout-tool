// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { cut, cutAll, cylinder, getBounds, unwrap, withScope } from 'brepjs';
import type { Shape3D, ValidSolid } from 'brepjs';
import { exportMeshStats, sharedVolumeMm3, volumeMm3 } from '../__kernel-tests__/solidProbes';
import { initBrepjs } from '../__kernel-tests__/wasmInit';
import {
  cornerArcMid,
  cornerRelief,
  reliefCentreMm,
  reliefReachMm,
  straightRelief,
} from './edgeRelief';
import { boxBetween } from './solids';

const SIDE = 10;
const RADIUS = 0.8;
const SIGNS = [1, -1] as const;

/** What a round takes out of a square edge, per millimetre of edge: the corner outside a 60° arc. */
function reliefAreaMm2(radius: number): number {
  return reliefReachMm(radius) * reliefCentreMm(radius) - (Math.PI * radius * radius) / 6;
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

describe('edge relief sizes', () => {
  it('stops the arc short of tangent, so it reaches less far than its radius', () => {
    expect(reliefCentreMm(1)).toBeCloseTo(Math.cos(Math.PI / 12), 12);
    expect(reliefReachMm(1)).toBeCloseTo(Math.SQRT1_2, 12);
    expect(reliefReachMm(RADIUS)).toBeLessThan(RADIUS);
  });

  it('finds the middle of a corner arc on the corner’s diagonal', () => {
    const [x, y] = cornerArcMid([10, 5], [-1, 1], 3);
    const centre = [10 - 3, 5 + 3];
    expect(Math.hypot(x - centre[0], y - centre[1])).toBeCloseTo(3, 12);
    expect(10 - x).toBeCloseTo(y - 5, 12);
  });
});

describe('straightRelief', () => {
  const cases = (['x', 'y'] as const).flatMap((along) =>
    SIGNS.flatMap((inward) => SIGNS.map((up) => ({ along, inward, up })))
  );

  it.each(cases)(
    'rounds the edge along $along that the solid lies $inward across and $up above',
    ({ along, inward, up }) => {
      withScope((scope) => {
        const block = scope.register(boxBetween([0, 0, 0], [SIDE, SIDE, SIDE]));
        const at = inward > 0 ? 0 : SIDE;
        const z = up > 0 ? 0 : SIDE;
        const relief = straightRelief(scope, {
          along,
          from: -1,
          to: SIDE + 1,
          at,
          z,
          inward,
          up,
          radius: RADIUS,
        });
        const rounded = scope.register(unwrap(cut(block as ValidSolid, relief as ValidSolid)));
        expectClosed(rounded);
        const removed = volumeMm3(block) - volumeMm3(rounded);
        expect(removed).toBeCloseTo(reliefAreaMm2(RADIUS) * SIDE, 3);

        // The kernel pads the bounds of a solid with curved faces by a few microns.
        const bounds = getBounds(rounded);
        expect(bounds.xMax - bounds.xMin).toBeCloseTo(SIDE, 1);
        expect(bounds.zMax - bounds.zMin).toBeCloseTo(SIDE, 1);

        // The sharp corner is gone, and the faces either side are whole past the arc's reach.
        const tip = 0.15;
        const across: [number, number] = inward > 0 ? [0, tip] : [SIDE - tip, SIDE];
        const height: [number, number] = up > 0 ? [0, tip] : [SIDE - tip, SIDE];
        const probe = scope.register(
          along === 'x'
            ? boxBetween([4, across[0], height[0]], [5, across[1], height[1]])
            : boxBetween([across[0], 4, height[0]], [across[1], 5, height[1]])
        );
        expect(sharedVolumeMm3(rounded, probe)).toBeLessThan(1e-6);
        const reach = reliefReachMm(RADIUS);
        const inAcross: [number, number] =
          inward > 0 ? [reach + 0.01, reach + 0.5] : [SIDE - reach - 0.5, SIDE - reach - 0.01];
        const flat = scope.register(
          along === 'x'
            ? boxBetween([4, inAcross[0], height[0]], [5, inAcross[1], height[1]])
            : boxBetween([inAcross[0], 4, height[0]], [inAcross[1], 5, height[1]])
        );
        expect(sharedVolumeMm3(rounded, flat)).toBeCloseTo(volumeMm3(flat), 6);
      });
    }
  );

  it('rounds only the span it is given', () => {
    withScope((scope) => {
      const block = scope.register(boxBetween([0, 0, 0], [SIDE, SIDE, SIDE]));
      const relief = straightRelief(scope, {
        along: 'y',
        from: 2,
        to: 5,
        at: 0,
        z: 0,
        inward: 1,
        up: 1,
        radius: RADIUS,
      });
      const rounded = scope.register(unwrap(cut(block as ValidSolid, relief as ValidSolid)));
      expectClosed(rounded);
      expect(volumeMm3(block) - volumeMm3(rounded)).toBeCloseTo(reliefAreaMm2(RADIUS) * 3, 3);
    });
  });
});

describe('cornerRelief', () => {
  const QUADRANTS = SIGNS.flatMap((x) => SIGNS.map((y) => [x, y] as const));

  it.each(SIGNS)('rounds the rim of a disc, on the face the solid lies %s above', (up) => {
    withScope((scope) => {
      const cornerRadius = 3;
      const height = 4;
      const disc = scope.register(cylinder(cornerRadius, height, { at: [0, 0, 0] }));
      const reliefs = QUADRANTS.map((quadrant) =>
        cornerRelief(scope, {
          centre: [0, 0],
          cornerRadius,
          quadrant,
          z: up > 0 ? 0 : height,
          up,
          radius: RADIUS,
        })
      );
      const rounded = scope.register(unwrap(cutAll(disc, reliefs as ValidSolid[])));
      expectClosed(rounded);
      // Pappus: the section's area swept round at its centroid, which lies
      // between the rim and the arc's reach inside it. A corner is cut a
      // little larger than the straight round it joins, and no more than that.
      const removed = volumeMm3(disc) - volumeMm3(rounded);
      const turn = 2 * Math.PI;
      expect(removed).toBeGreaterThan(
        turn * (cornerRadius - reliefReachMm(RADIUS)) * reliefAreaMm2(RADIUS)
      );
      expect(removed).toBeLessThan(turn * cornerRadius * reliefAreaMm2(1.06 * RADIUS));
      const bounds = getBounds(rounded);
      expect(bounds.xMax).toBeCloseTo(cornerRadius, 1);
      expect(bounds.zMax - bounds.zMin).toBeCloseTo(height, 1);
    });
  });

  it('cuts one quadrant, a little past its two ends, and leaves the others whole', () => {
    withScope((scope) => {
      const cornerRadius = 3;
      const disc = scope.register(cylinder(cornerRadius, 4, { at: [0, 0, 0] }));
      const one = cornerRelief(scope, {
        centre: [0, 0],
        cornerRadius,
        quadrant: [1, -1],
        z: 0,
        up: 1,
        radius: RADIUS,
      });
      const rounded = scope.register(unwrap(cut(disc, one as ValidSolid)));
      expectClosed(rounded);
      expect(volumeMm3(disc) - volumeMm3(rounded)).toBeGreaterThan(0.1);
      const opposite = scope.register(boxBetween([-cornerRadius, 0.5, 0], [-0.5, cornerRadius, 4]));
      expect(sharedVolumeMm3(rounded, opposite)).toBeCloseTo(sharedVolumeMm3(disc, opposite), 6);
      // The sharp rim is gone right up to the quadrant's end, where a straight round takes over.
      const atEnd = scope.register(
        boxBetween([cornerRadius - 0.1, -0.05, 0], [cornerRadius, 0.05, 0.1])
      );
      expect(sharedVolumeMm3(rounded, atEnd)).toBeLessThan(1e-6);
    });
  });

  it('refuses a corner too tight to carry the round', () => {
    withScope((scope) => {
      expect(() =>
        cornerRelief(scope, {
          centre: [0, 0],
          cornerRadius: 1.2,
          quadrant: [1, 1],
          z: 0,
          up: 1,
          radius: RADIUS,
        })
      ).toThrow(/too tight/);
    });
  });
});
