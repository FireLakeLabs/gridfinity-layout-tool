/**
 * A flat plate with a pinned hinge along one edge or two. Each plate of a book
 * box prints on its own, outer face on the bed, and a length of filament
 * pushed through the knuckles joins two of them.
 *
 * Frame: a hinge axis runs along Y at `BOOK_HINGE_AXIS_Z_MM` above the bed. A
 * cover's knuckles alternate with the spine's along it, a cover's at both ends,
 * so a cover holds both ends of the pin. Each knuckle reaches across the axis
 * to a side flat, the plane that lies in the other plate's outer face once the
 * two stand square.
 *
 * A plate is primitives fused oversize and then trimmed by one outline, so
 * every upright face comes from one cut through material. Fusing parts that
 * already end on a shared plane is what OCCT gets wrong.
 */

import { cone, cutAll, cylinder, draw, fuse, intersect, unwrap } from 'brepjs';
import type { DisposalScope, Shape3D, ValidSolid } from 'brepjs';
import {
  BOOK_HINGE_AXIS_Z_MM,
  BOOK_HINGE_KNUCKLE_RADIUS_MM,
  BOOK_HINGE_LEAF_EDGE_MM,
  BOOK_HINGE_PIN_LEAD_IN_MM,
  BOOK_HINGE_PIN_SEAT_END_DIAMETER_MM,
  BOOK_HINGE_PIN_SEAT_LENGTH_MM,
} from '@/shared/constants/bookFit';
import { BOOK_EDGE_RADIUS_MM, BOOK_HINGE_EDGE_RADIUS_MM } from '@/shared/constants/bookShell';
import { COPLANAR_MARGIN } from '../generatorConstants';
import { sketch } from '../meshUtils';
import { cornerArcMid, cornerRelief, reliefReachMm, straightRelief } from './edgeRelief';
import { boxBetween } from './solids';
import type { Point2 } from './solids';

export type KnuckleOwner = 'cover' | 'spine';

export interface PinHingeSpec {
  /** Y of the first knuckle's face. The knuckles run toward +Y. */
  readonly yStart: number;
  /** Knuckle lengths along the axis. Even positions are a cover's. */
  readonly knuckleLengths: readonly number[];
  /** Between the facing ends of two knuckles. */
  readonly gapMm: number;
  readonly boreDiameterMm: number;
}

export interface HingeKnuckle {
  readonly owner: KnuckleOwner;
  readonly y0: number;
  readonly y1: number;
}

export interface HingedEdge {
  readonly axisX: number;
  readonly owner: KnuckleOwner;
  readonly hinge: PinHingeSpec;
  /** Toward which end of Y the pin goes in. Its seat is at the other end. */
  readonly pinEntry: 1 | -1;
}

export interface FreeEdge {
  readonly x: number;
  readonly cornerRadiusMm: number;
}

export interface HingedPlateSpec {
  readonly thicknessMm: number;
  readonly yLo: number;
  readonly yHi: number;
  /** The hinge on the plate's −X edge. */
  readonly left: HingedEdge;
  /** A second hinge on the +X edge, or a free edge with two rounded corners. */
  readonly right: HingedEdge | FreeEdge;
  /**
   * Whether to round the leaf edge on the plate's inner face. Not where a wall
   * stands on that edge, which the round would undercut.
   */
  readonly roundInnerLeafEdge: boolean;
}

const R = BOOK_HINGE_KNUCKLE_RADIUS_MM;
const AXIS_Z = BOOK_HINGE_AXIS_Z_MM;
const EDGE = BOOK_HINGE_LEAF_EDGE_MM;
const M = COPLANAR_MARGIN;
const ROUND = BOOK_EDGE_RADIUS_MM;
const HINGE_ROUND = BOOK_HINGE_EDGE_RADIUS_MM;
/**
 * A round stops this far short of an inside corner. Run to the corner, its end
 * would lie in the face it stops at.
 */
const STOP_SHORT_MM = 0.1;
/** The plain bore runs this far into the seat's taper, so the two cutters share volume. */
const SEAT_OVERLAP_MM = 0.5;
const MIN_KNUCKLE_MM = BOOK_HINGE_PIN_SEAT_LENGTH_MM + 2;

export function pinHingeLengthMm(spec: PinHingeSpec): number {
  const total = spec.knuckleLengths.reduce((sum, length) => sum + length, 0);
  return total + (spec.knuckleLengths.length - 1) * spec.gapMm;
}

export function layoutPinHinge(spec: PinHingeSpec): readonly HingeKnuckle[] {
  const { knuckleLengths, gapMm } = spec;
  const count = knuckleLengths.length;
  if (count < 3 || count % 2 === 0) {
    throw new Error(`pin hinge: ${count} knuckles, need an odd count of 3 or more`);
  }
  if (!(gapMm > 0)) throw new Error(`pin hinge: knuckle gap ${gapMm} must be above 0`);
  // The bore has to leave a wall between itself and the flat the knuckle prints on.
  if (!(spec.boreDiameterMm > 0) || spec.boreDiameterMm / 2 >= AXIS_Z - 1) {
    throw new Error(`pin hinge: bore ${spec.boreDiameterMm} mm does not fit the knuckle`);
  }
  let y = spec.yStart;
  return knuckleLengths.map((length, i): HingeKnuckle => {
    if (!(length >= MIN_KNUCKLE_MM)) {
      throw new Error(`pin hinge: knuckle ${length} mm long, need ${MIN_KNUCKLE_MM} mm`);
    }
    const knuckle: HingeKnuckle = { owner: i % 2 === 0 ? 'cover' : 'spine', y0: y, y1: y + length };
    y += length + gapMm;
    return knuckle;
  });
}

function isHinged(edge: HingedEdge | FreeEdge): edge is HingedEdge {
  return 'hinge' in edge;
}

interface PathStep {
  readonly to: Point2;
  /** Set for an arc: a point it passes through. */
  readonly mid?: Point2;
}

interface SidePath {
  readonly start: Point2;
  readonly steps: readonly PathStep[];
}

interface HingeSide {
  readonly edge: HingedEdge;
  /** Which way the plate lies from the axis. */
  readonly plate: 1 | -1;
  /** The leaf edge and the side flat. */
  readonly xEdge: number;
  readonly xFlat: number;
  /** This plate's own knuckles, tail to head. */
  readonly teeth: readonly HingeKnuckle[];
}

function hingeSide(edge: HingedEdge, plate: 1 | -1): HingeSide {
  return {
    edge,
    plate,
    xEdge: edge.axisX + plate * EDGE,
    xFlat: edge.axisX - plate * AXIS_Z,
    teeth: layoutPinHinge(edge.hinge).filter((k) => k.owner === edge.owner),
  };
}

function arcStep(corner: Point2, to: Point2, inward: Point2, radius: number): PathStep {
  return { to, mid: cornerArcMid(corner, inward, radius) };
}

/**
 * One hinged side of the outline, walked counter-clockwise round the plate:
 * down the −X side, up the +X side.
 */
function hingeSidePath(side: HingeSide, yLo: number, yHi: number): SidePath {
  const { plate: s, xEdge, xFlat } = side;
  const d = s > 0 ? -1 : 1;
  const yStart = d > 0 ? yLo : yHi;
  const yEnd = d > 0 ? yHi : yLo;
  const teeth = d > 0 ? side.teeth : [...side.teeth].reverse();
  const steps: PathStep[] = [];
  const own = side.edge.owner === 'cover';
  const xCorner = own ? xFlat : xEdge;

  const start: Point2 = [xCorner + s * ROUND, yStart];
  steps.push(arcStep([xCorner, yStart], [xCorner, yStart + d * ROUND], [s, d], ROUND));

  teeth.forEach((tooth, index) => {
    const first = d > 0 ? tooth.y0 : tooth.y1;
    const second = d > 0 ? tooth.y1 : tooth.y0;
    const opensPlate = own && index === 0;
    const closesPlate = own && index === teeth.length - 1;
    if (!opensPlate) {
      steps.push({ to: [xEdge, first] }, { to: [xFlat + s * HINGE_ROUND, first] });
      steps.push(arcStep([xFlat, first], [xFlat, first + d * HINGE_ROUND], [s, d], HINGE_ROUND));
    }
    if (!closesPlate) {
      steps.push({ to: [xFlat, second - d * HINGE_ROUND] });
      steps.push(arcStep([xFlat, second], [xFlat + s * HINGE_ROUND, second], [s, -d], HINGE_ROUND));
      steps.push({ to: [xEdge, second] });
    }
  });

  steps.push({ to: [xCorner, yEnd - d * ROUND] });
  steps.push(arcStep([xCorner, yEnd], [xCorner + s * ROUND, yEnd], [s, -d], ROUND));
  return { start, steps };
}

function freeSidePath(edge: FreeEdge, yLo: number, yHi: number): SidePath {
  const { x, cornerRadiusMm: r } = edge;
  return {
    start: [x - r, yLo],
    steps: [
      arcStep([x, yLo], [x, yLo + r], [-1, 1], r),
      { to: [x, yHi - r] },
      arcStep([x, yHi], [x - r, yHi], [-1, -1], r),
    ],
  };
}

function at(point: Point2): [number, number] {
  return [point[0], point[1]];
}

function buildKeep(scope: DisposalScope, left: SidePath, right: SidePath): Shape3D {
  let pen = draw(at(right.start));
  for (const path of [right, left]) {
    if (path === left) pen = pen.lineTo(at(left.start));
    for (const step of path.steps) {
      pen = step.mid ? pen.threePointsArcTo(at(step.to), at(step.mid)) : pen.lineTo(at(step.to));
    }
  }
  return scope.register(sketch(pen.close(), 'XY', 0).extrude(AXIS_Z + R + M));
}

/** Where a plate's head and tail edges start and stop being a plain slab edge. */
interface EdgeRun {
  /** The outer face's edge runs from here. */
  readonly outer: number;
  /** The inner face's edge runs from here: a cover's stops at its barrel. */
  readonly inner: number;
}

function hingeRun(side: HingeSide): EdgeRun {
  const { plate: s, xEdge, xFlat } = side;
  if (side.edge.owner === 'cover') {
    return { outer: xFlat - s * M, inner: side.edge.axisX + s * R };
  }
  // A spine's corner has no round of its own: this one and the leaf edge's cross on it.
  const past = xEdge - s * M;
  return { outer: past, inner: past };
}

function perimeterReliefs(
  scope: DisposalScope,
  spec: HingedPlateSpec,
  left: HingeSide,
  right: HingeSide | undefined
): Shape3D[] {
  const { yLo, yHi, thicknessMm: top } = spec;
  const cutters: Shape3D[] = [];
  const faces: readonly (readonly [number, 1 | -1, keyof EdgeRun])[] = [
    [0, 1, 'outer'],
    [top, -1, 'inner'],
  ];
  const free = isHinged(spec.right) ? undefined : spec.right;
  const leftRun = hingeRun(left);
  const rightRun = right ? hingeRun(right) : undefined;

  for (const [z, up, face] of faces) {
    const from = leftRun[face];
    const to = rightRun ? rightRun[face] : (free?.x ?? 0) - (free?.cornerRadiusMm ?? 0) + M;
    for (const [at, inward] of [
      [yLo, 1],
      [yHi, -1],
    ] as const) {
      cutters.push(
        straightRelief(scope, { along: 'x', from, to, at, z, inward, up, radius: ROUND })
      );
    }
    if (free) {
      const r = free.cornerRadiusMm;
      cutters.push(
        straightRelief(scope, {
          along: 'y',
          from: yLo + r - M,
          to: yHi - r + M,
          at: free.x,
          z,
          inward: -1,
          up,
          radius: ROUND,
        })
      );
      for (const [cy, qy] of [
        [yLo + r, -1],
        [yHi - r, 1],
      ] as const) {
        cutters.push(
          cornerRelief(scope, {
            centre: [free.x - r, cy],
            cornerRadius: r,
            quadrant: [1, qy],
            z,
            up,
            radius: ROUND,
          })
        );
      }
    }
  }
  return cutters;
}

/** The stretches of leaf edge between this plate's knuckles, where the other plate's turn. */
function leafEdgeSpans(side: HingeSide, yLo: number, yHi: number): [number, number][] {
  const spans: [number, number][] = [];
  const { teeth } = side;
  if (side.edge.owner === 'spine') {
    spans.push([yLo - M, teeth[0].y0 - STOP_SHORT_MM]);
  }
  for (let i = 0; i + 1 < teeth.length; i++) {
    spans.push([teeth[i].y1 + STOP_SHORT_MM, teeth[i + 1].y0 - STOP_SHORT_MM]);
  }
  if (side.edge.owner === 'spine') {
    spans.push([teeth[teeth.length - 1].y1 + STOP_SHORT_MM, yHi + M]);
  }
  return spans;
}

function hingeReliefs(scope: DisposalScope, spec: HingedPlateSpec, side: HingeSide): Shape3D[] {
  const { yLo, yHi, thicknessMm: top } = spec;
  const { plate: s, xEdge, xFlat } = side;
  const cutters: Shape3D[] = [];
  for (const [from, to] of leafEdgeSpans(side, yLo, yHi)) {
    const edge = { along: 'y', from, to, at: xEdge, inward: s, radius: HINGE_ROUND } as const;
    cutters.push(straightRelief(scope, { ...edge, z: 0, up: 1 }));
    if (spec.roundInnerLeafEdge) cutters.push(straightRelief(scope, { ...edge, z: top, up: -1 }));
  }
  // Out past the knuckle's tip, and short of the leaf edge it grows from.
  const tip = xFlat - s * M;
  const root = xEdge - s * STOP_SHORT_MM;
  for (const tooth of side.teeth) {
    for (const [at, inward] of [
      [tooth.y0, 1],
      [tooth.y1, -1],
    ] as const) {
      // A cover's end knuckles end on the plate's own head and tail, rounded with those.
      if (Math.abs(at - yLo) < 1e-6 || Math.abs(at - yHi) < 1e-6) continue;
      cutters.push(
        straightRelief(scope, {
          along: 'x',
          from: Math.min(tip, root),
          to: Math.max(tip, root),
          at,
          z: 0,
          inward,
          up: 1,
          radius: HINGE_ROUND,
        })
      );
    }
  }
  return cutters;
}

/**
 * A bore's section: round below, closing to a point above, so its roof prints
 * as two 45° slopes and not as a bridge that sags into the pin's way.
 */
function teardropBore(
  scope: DisposalScope,
  axisX: number,
  radius: number,
  yLo: number,
  yHi: number
): Shape3D {
  const reach = radius * Math.SQRT1_2;
  const section = draw([axisX, AXIS_Z + radius * Math.SQRT2])
    .lineTo([axisX - reach, AXIS_Z + reach])
    .threePointsArcTo([axisX + reach, AXIS_Z + reach], [axisX, AXIS_Z - radius])
    .close();
  // An XZ sketch at origin o extrudes over y from −o − length to −o.
  return scope.register(sketch(section, 'XZ', -yHi).extrude(yHi - yLo));
}

function pinBores(scope: DisposalScope, spec: HingedPlateSpec, side: HingeSide): Shape3D[] {
  const { yLo, yHi } = spec;
  const { axisX, pinEntry: e, hinge } = side.edge;
  const radius = hinge.boreDiameterMm / 2;
  if (side.edge.owner === 'spine') {
    return [teardropBore(scope, axisX, radius, yLo - M, yHi + M)];
  }
  const mouth = e > 0 ? yHi : yLo;
  const seatEnd = e > 0 ? yLo : yHi;
  const seatStart = seatEnd + e * BOOK_HINGE_PIN_SEAT_LENGTH_MM;
  const endRadius = BOOK_HINGE_PIN_SEAT_END_DIAMETER_MM / 2;
  const taper = (radius - endRadius) / BOOK_HINGE_PIN_SEAT_LENGTH_MM;
  const plainFrom = seatStart - e * SEAT_OVERLAP_MM;
  const plainTo = mouth + e * M;
  return [
    teardropBore(scope, axisX, radius, Math.min(plainFrom, plainTo), Math.max(plainFrom, plainTo)),
    // The seat, tapering on out through the knuckle's end face.
    scope.register(
      cone(radius, endRadius - taper * M, BOOK_HINGE_PIN_SEAT_LENGTH_MM + M, {
        at: [axisX, seatStart, AXIS_Z],
        axis: [0, -e, 0],
      })
    ),
    scope.register(
      cone(radius, radius + BOOK_HINGE_PIN_LEAD_IN_MM + M, BOOK_HINGE_PIN_LEAD_IN_MM + M, {
        at: [axisX, mouth - e * BOOK_HINGE_PIN_LEAD_IN_MM, AXIS_Z],
        axis: [0, e, 0],
      })
    ),
  ];
}

/** The result is registered on `scope`. */
export function buildHingedPlate(scope: DisposalScope, spec: HingedPlateSpec): Shape3D {
  const { yLo, yHi, thicknessMm: top } = spec;
  if (!(top > reliefReachMm(ROUND) * 2) || top >= AXIS_Z + R) {
    throw new Error(`pin hinge: plate thickness ${top} is outside the barrel`);
  }
  const left = hingeSide(spec.left, 1);
  const right = isHinged(spec.right) ? hingeSide(spec.right, -1) : undefined;
  const xHi = right ? right.edge.axisX : (spec.right as FreeEdge).x + M;
  if (!(xHi - spec.left.axisX > 2 * EDGE + M)) {
    throw new Error('pin hinge: the plate is too narrow to carry its hinges');
  }
  for (const side of [left, right]) {
    if (!side) continue;
    const knuckles = layoutPinHinge(side.edge.hinge);
    const y0 = knuckles[0].y0;
    const y1 = knuckles[knuckles.length - 1].y1;
    if (Math.abs(y0 - yLo) > 1e-6 || Math.abs(y1 - yHi) > 1e-6) {
      throw new Error('pin hinge: a hinge has to run the whole length of its plate');
    }
  }

  let raw: Shape3D = scope.register(
    boxBetween([spec.left.axisX, yLo - M, -M], [xHi, yHi + M, top])
  );
  for (const side of [left, right]) {
    if (!side) continue;
    const barrel = scope.register(
      cylinder(R, yHi - yLo + 2 * M, { at: [side.edge.axisX, yLo - M, AXIS_Z], axis: [0, 1, 0] })
    );
    raw = scope.register(unwrap(fuse(raw as ValidSolid, barrel)));
  }
  const keep = buildKeep(
    scope,
    hingeSidePath(left, yLo, yHi),
    right ? hingeSidePath(right, yLo, yHi) : freeSidePath(spec.right as FreeEdge, yLo, yHi)
  );
  const solid = scope.register(unwrap(intersect(raw as ValidSolid, keep as ValidSolid)));

  const cutters: Shape3D[] = perimeterReliefs(scope, spec, left, right);
  for (const side of [left, right]) {
    if (!side) continue;
    cutters.push(...hingeReliefs(scope, spec, side), ...pinBores(scope, spec, side));
  }
  return scope.register(unwrap(cutAll(solid, cutters as ValidSolid[])));
}
