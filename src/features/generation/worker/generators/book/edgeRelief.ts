/**
 * Cutters that round a square edge.
 *
 * The kernel's own fillet refuses a finished hinge leaf, so a round is cut. Its
 * arc is drawn a few degrees short of tangent to the two faces it joins. A
 * cutter that ends tangent to a face shares a line with that face and no
 * volume, which is the boolean a kernel gets wrong. Short of tangent, the
 * arc passes through each face and leaves a crease too flat to see or feel.
 */

import { cut, cylinder, draw, intersect, torus, unwrap } from 'brepjs';
import type { DisposalScope, Shape3D, ValidSolid } from 'brepjs';
import { COPLANAR_MARGIN } from '../generatorConstants';
import { sketch } from '../meshUtils';
import { boxBetween } from './solids';

const M = COPLANAR_MARGIN;
const SHORT_OF_TANGENT_RAD = (15 * Math.PI) / 180;
const OFF_DIAGONAL = 1 - Math.SQRT1_2;
/**
 * A corner's round is cut this much larger than the straight rounds it joins,
 * and runs this far past where they take over. Cut to the same size, the two
 * cutters would touch along a line without crossing, the same boolean again.
 * The step this leaves where they meet is too small to print.
 */
const CORNER_OVERCUT = 1.05;
const CORNER_PAST_MM = 0.2;

/** How far in from the edge the arc's centre stands, along each face. */
export function reliefCentreMm(radius: number): number {
  return radius * Math.cos(SHORT_OF_TANGENT_RAD);
}

/** How far along each face the round reaches from the edge. */
export function reliefReachMm(radius: number): number {
  return radius * (Math.cos(SHORT_OF_TANGENT_RAD) - Math.sin(SHORT_OF_TANGENT_RAD));
}

export interface StraightRelief {
  /** The axis the edge runs along, and the span of it to round. */
  readonly along: 'x' | 'y';
  readonly from: number;
  readonly to: number;
  /** The edge's place on the other horizontal axis, and its height. */
  readonly at: number;
  readonly z: number;
  /** Which way the solid lies from the edge, across and in height. */
  readonly inward: 1 | -1;
  readonly up: 1 | -1;
  readonly radius: number;
}

export function straightRelief(scope: DisposalScope, spec: StraightRelief): Shape3D {
  const { at, z, inward, up, radius } = spec;
  const c = reliefCentreMm(radius);
  const place = (u: number, v: number): [number, number] => [at + inward * u, z + up * v];
  const low = place(c, c - radius);
  const side = place(c - radius, c);
  const mid = place(c - radius * Math.SQRT1_2, c - radius * Math.SQRT1_2);
  const outer: readonly [number, number][] = [place(-M, c), place(-M, -M), place(c, -M)];
  // Mirroring once reverses the winding; keep it counter-clockwise.
  const section =
    inward * up > 0
      ? draw(low).threePointsArcTo(side, mid).lineTo(outer[0]).lineTo(outer[1]).lineTo(outer[2])
      : draw(side).threePointsArcTo(low, mid).lineTo(outer[2]).lineTo(outer[1]).lineTo(outer[0]);
  const length = spec.to - spec.from;
  return scope.register(
    spec.along === 'x'
      ? sketch(section.close(), 'YZ', spec.from).extrude(length)
      : // An XZ sketch at origin o extrudes over y from −o − length to −o.
        sketch(section.close(), 'XZ', -spec.to).extrude(length)
  );
}

export interface CornerRelief {
  /** The vertical axis the outline turns about, and the radius it turns at. */
  readonly centre: readonly [number, number];
  readonly cornerRadius: number;
  /** Which way the corner lies from that axis. */
  readonly quadrant: readonly [1 | -1, 1 | -1];
  readonly z: number;
  readonly up: 1 | -1;
  readonly radius: number;
}

/**
 * Rounds the edge that runs round a rounded corner of an outline. The straight
 * reliefs either side run on past where it ends, so the three overlap.
 */
export function cornerRelief(scope: DisposalScope, spec: CornerRelief): Shape3D {
  const { centre, cornerRadius, quadrant, z, up } = spec;
  const [cx, cy] = centre;
  const radius = spec.radius * CORNER_OVERCUT;
  const c = reliefCentreMm(radius);
  const ringMajor = cornerRadius - c;
  if (!(ringMajor > radius)) {
    throw new Error(
      `edge relief: a ${cornerRadius} mm corner is too tight for a ${spec.radius} mm round`
    );
  }
  const zLo = up > 0 ? z - M : z - c;
  const zHi = up > 0 ? z + c : z + M;
  const outer = scope.register(cylinder(cornerRadius + M, zHi - zLo, { at: [cx, cy, zLo] }));
  // Inside the ring's own circle the edge is out of reach, and the solid stays whole.
  const core = scope.register(cylinder(ringMajor, zHi - zLo + 2 * M, { at: [cx, cy, zLo - M] }));
  const ring = scope.register(unwrap(cut(outer, core)));
  const kept = scope.register(torus(ringMajor, radius, { at: [cx, cy, z + up * c] }));
  const relieved = scope.register(unwrap(cut(ring, kept)));
  const reach = cornerRadius + 2 * M;
  const span = (at: number, toward: 1 | -1): [number, number] =>
    toward > 0 ? [at - CORNER_PAST_MM, at + reach] : [at - reach, at + CORNER_PAST_MM];
  const [xLo, xHi] = span(cx, quadrant[0]);
  const [yLo, yHi] = span(cy, quadrant[1]);
  const sector = scope.register(boxBetween([xLo, yLo, zLo - M], [xHi, yHi, zHi + M]));
  return scope.register(unwrap(intersect(relieved, sector as ValidSolid)));
}

/** Mid-point of the quarter arc that rounds an outline's corner, for `threePointsArcTo`. */
export function cornerArcMid(
  corner: readonly [number, number],
  inward: readonly [number, number],
  radius: number
): [number, number] {
  return [
    corner[0] + inward[0] * radius * OFF_DIAGONAL,
    corner[1] + inward[1] * radius * OFF_DIAGONAL,
  ];
}
