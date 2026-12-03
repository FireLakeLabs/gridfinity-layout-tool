/**
 * Print-in-place hinge between two flat leaves that print side by side, outer
 * faces on the bed.
 *
 * Frame: the axis runs along Y on x = 0 at `BOOK_HINGE_AXIS_Z_MM`. The lid leaf
 * lies on +X and the spine leaf on −X. Closing the book turns the lid about the
 * axis so its far edge rises, until it stands square to the spine.
 *
 * Knuckles alternate lid, spine, lid along the axis. Each lid knuckle carries a
 * 45° frustum pin on every face that has a neighbour, and the spine knuckle
 * beside it carries the socket. Nothing bridges and nothing needs support.
 *
 * Every solid here is primitives fused oversize and then trimmed, so each final
 * face comes from one cut through material. Fusing parts that already end on a
 * shared plane is what OCCT gets wrong.
 */

import { cone, cutAll, cylinder, fuse, intersect, unwrap } from 'brepjs';
import type { DisposalScope, Shape3D, ValidSolid } from 'brepjs';
import {
  BOOK_HINGE_AXIS_Z_MM,
  BOOK_HINGE_FOOT_RELIEF_MM,
  BOOK_HINGE_KNUCKLE_RADIUS_MM,
  BOOK_HINGE_LEAF_EDGE_MM,
  BOOK_HINGE_PIN_BASE_RADIUS_MM,
  BOOK_HINGE_PIN_TIP_RADIUS_MM,
} from '@/shared/constants/bookFit';
import { COPLANAR_MARGIN } from '../generatorConstants';
import { sketch } from '../meshUtils';
import { boxBetween, polygon } from './solids';
import type { Point2 } from './solids';

export type HingeSide = 'lid' | 'spine';

export interface ConeHingeSpec {
  /** Y of the hinge's first knuckle face. The knuckles run toward +Y. */
  readonly yStart: number;
  /**
   * Knuckle lengths along the axis. Even positions belong to the lid, so an odd
   * count puts a lid knuckle at both ends and traps the spine between them.
   */
  readonly knuckleLengths: readonly number[];
  /** Gap between every pair of facing hinge surfaces, measured square to them. */
  readonly clearanceMm: number;
}

export interface HingeLeafSpec {
  readonly side: HingeSide;
  readonly thicknessMm: number;
  /** The leaf reaches this far from the axis. Its hinge-side edge is fixed by the hinge. */
  readonly widthFromAxisMm: number;
  /** The leaf's extent along the axis. It must pass every hinge end by `COPLANAR_MARGIN`. */
  readonly yLo: number;
  readonly yHi: number;
}

export interface HingeKnuckle {
  readonly side: HingeSide;
  readonly y0: number;
  readonly y1: number;
  /** Whether a knuckle of the other leaf faces this one across `y0`, and across `y1`. */
  readonly neighbourBelow: boolean;
  readonly neighbourAbove: boolean;
}

const R = BOOK_HINGE_KNUCKLE_RADIUS_MM;
const AXIS_Z = BOOK_HINGE_AXIS_Z_MM;
const EDGE = BOOK_HINGE_LEAF_EDGE_MM;
const M = COPLANAR_MARGIN;
const PIN_LENGTH = BOOK_HINGE_PIN_BASE_RADIUS_MM - BOOK_HINGE_PIN_TIP_RADIUS_MM;
/**
 * How far a pin's frustum starts inside its knuckle. Deeper and the frustum,
 * still widening at 45°, would break out through the knuckle's two flats.
 */
const PIN_ROOT_MM = 0.5;
const MIN_LID_KNUCKLE_MM = 2;
/** A spine knuckle keeps this much solid between the sockets in its two faces. */
const MIN_SOCKET_WEB_MM = 1.5;
const MIN_SPINE_KNUCKLE_MM = 2 * PIN_LENGTH + MIN_SOCKET_WEB_MM;

export function coneHingeLengthMm(spec: ConeHingeSpec): number {
  const total = spec.knuckleLengths.reduce((sum, length) => sum + length, 0);
  return total + (spec.knuckleLengths.length - 1) * spec.clearanceMm;
}

export function layoutConeHinge(spec: ConeHingeSpec): readonly HingeKnuckle[] {
  const { knuckleLengths, clearanceMm } = spec;
  const count = knuckleLengths.length;
  if (count < 3 || count % 2 === 0) {
    throw new Error(`cone hinge: ${count} knuckles, need an odd count of 3 or more`);
  }
  // A pin that never enters its socket holds nothing.
  if (!(clearanceMm > 0) || clearanceMm >= PIN_LENGTH) {
    throw new Error(`cone hinge: clearance ${clearanceMm} is outside 0 to ${PIN_LENGTH}`);
  }
  let y = spec.yStart;
  return knuckleLengths.map((length, i): HingeKnuckle => {
    const side: HingeSide = i % 2 === 0 ? 'lid' : 'spine';
    const least = side === 'lid' ? MIN_LID_KNUCKLE_MM : MIN_SPINE_KNUCKLE_MM;
    if (!(length >= least)) {
      throw new Error(`cone hinge: ${side} knuckle ${length} mm long, need ${least} mm`);
    }
    const knuckle: HingeKnuckle = {
      side,
      y0: y,
      y1: y + length,
      neighbourBelow: i > 0,
      neighbourAbove: i < count - 1,
    };
    y += length + clearanceMm;
    return knuckle;
  });
}

/**
 * Plan view of what a leaf keeps: everything past its edge, plus a tooth out to
 * its side flat across each of its own knuckles. The side flat is the plane
 * that lies flush with the other leaf's outer face once the book is closed.
 */
function keepOutline(
  leaf: HingeLeafSpec,
  own: readonly HingeKnuckle[],
  sign: 1 | -1
): readonly Point2[] {
  const far = sign * (leaf.widthFromAxisMm + M);
  const edge = sign * EDGE;
  const flat = -sign * AXIS_Z;
  const lo = leaf.yLo - M;
  const hi = leaf.yHi + M;
  const points: Point2[] = [
    [far, lo],
    [far, hi],
    [edge, hi],
  ];
  for (const k of [...own].sort((a, b) => b.y0 - a.y0)) {
    points.push([edge, k.y1], [flat, k.y1], [flat, k.y0], [edge, k.y0]);
  }
  points.push([edge, lo]);
  // Mirroring for the spine reverses the winding; keep it counter-clockwise.
  return sign === 1 ? points : points.reverse();
}

/**
 * Wedge that takes the bed edge off a knuckle face. `outward` points from the
 * knuckle to its neighbour. It stops inside the knuckle's own web, short of the
 * leaf edge, so it never notches the leaf.
 */
function footRelief(scope: DisposalScope, faceY: number, outward: 1 | -1): Shape3D {
  const relief = BOOK_HINGE_FOOT_RELIEF_MM;
  const reach = AXIS_Z + M;
  const wedge = polygon([
    [faceY + outward * M, -M],
    [faceY - outward * (relief + M), -M],
    [faceY + outward * M, relief + M],
  ]);
  return scope.register(sketch(wedge, 'YZ', -reach).extrude(2 * reach));
}

/**
 * A 45° frustum on the axis whose surface crosses `faceY` at `radiusAtFace`,
 * narrowing toward `direction` for `lengthPastFace` and starting `lead` before
 * the face.
 */
function frustum(
  scope: DisposalScope,
  faceY: number,
  direction: 1 | -1,
  radiusAtFace: number,
  lengthPastFace: number,
  lead: number
): Shape3D {
  return scope.register(
    cone(radiusAtFace + lead, radiusAtFace - lengthPastFace, lengthPastFace + lead, {
      at: [0, faceY - direction * lead, AXIS_Z],
      axis: [0, direction, 0],
    })
  );
}

/**
 * One leaf with its knuckles and their pins or sockets, ready for the caller's
 * own features. `hinges` share the leaf's edge and must not overlap. The result
 * is registered on `scope`.
 */
export function buildHingedLeaf(
  scope: DisposalScope,
  hinges: readonly ConeHingeSpec[],
  leaf: HingeLeafSpec
): Shape3D {
  if (hinges.length === 0) throw new Error('cone hinge: a hinged leaf needs a hinge');
  const top = leaf.thicknessMm;
  // The web has to rise clear of the foot relief, and stop below the barrel's top.
  if (!(top > BOOK_HINGE_FOOT_RELIEF_MM) || top >= AXIS_Z + R) {
    throw new Error(`cone hinge: leaf thickness ${top} is outside the barrel`);
  }
  if (!(leaf.widthFromAxisMm > EDGE + M)) {
    throw new Error(`cone hinge: leaf width ${leaf.widthFromAxisMm} leaves no leaf`);
  }

  const layouts = hinges.map(layoutConeHinge);
  const spans = layouts
    .map((knuckles) => ({ y0: knuckles[0].y0, y1: knuckles[knuckles.length - 1].y1 }))
    .sort((a, b) => a.y0 - b.y0);
  spans.forEach((span, i) => {
    const floor = i === 0 ? leaf.yLo : spans[i - 1].y1;
    if (span.y0 < floor + M || span.y1 > leaf.yHi - M) {
      throw new Error('cone hinge: hinges must sit inside the leaf and apart from each other');
    }
  });

  const sign = leaf.side === 'lid' ? 1 : -1;
  const own = layouts.flat().filter((k) => k.side === leaf.side);
  const far = sign * leaf.widthFromAxisMm;

  let raw: Shape3D = scope.register(
    boxBetween([Math.min(0, far), leaf.yLo, -M], [Math.max(0, far), leaf.yHi, top])
  );
  for (const span of spans) {
    const barrel = scope.register(
      cylinder(R, span.y1 - span.y0 + M, { at: [0, span.y0 - M / 2, AXIS_Z], axis: [0, 1, 0] })
    );
    raw = scope.register(unwrap(fuse(raw as ValidSolid, barrel)));
  }
  const keep = scope.register(
    sketch(polygon(keepOutline(leaf, own, sign)), 'XY', 0).extrude(AXIS_Z + R + M)
  );
  let solid: Shape3D = scope.register(unwrap(intersect(raw as ValidSolid, keep as ValidSolid)));

  const cutters: Shape3D[] = [];
  for (const k of own) {
    const faces: readonly (readonly [number, 1 | -1])[] = [
      ...(k.neighbourBelow ? [[k.y0, -1] as const] : []),
      ...(k.neighbourAbove ? [[k.y1, 1] as const] : []),
    ];
    for (const [faceY, outward] of faces) {
      cutters.push(footRelief(scope, faceY, outward));
      if (leaf.side === 'lid') {
        const pin = frustum(
          scope,
          faceY,
          outward,
          BOOK_HINGE_PIN_BASE_RADIUS_MM,
          PIN_LENGTH,
          PIN_ROOT_MM
        );
        solid = scope.register(unwrap(fuse(solid as ValidSolid, pin as ValidSolid)));
      }
    }
  }
  if (leaf.side === 'spine') {
    for (let h = 0; h < hinges.length; h++) {
      // The pin's frustum, grown square to its surface by the clearance. The
      // lid face is one clearance back along the axis, so at the spine face the
      // socket is (√2 − 1) clearances wider than the pin's base.
      const mouth = BOOK_HINGE_PIN_BASE_RADIUS_MM + (Math.SQRT2 - 1) * hinges[h].clearanceMm;
      for (const k of layouts[h]) {
        if (k.side !== 'spine') continue;
        cutters.push(frustum(scope, k.y0, 1, mouth, PIN_LENGTH, M));
        cutters.push(frustum(scope, k.y1, -1, mouth, PIN_LENGTH, M));
      }
    }
  }
  return scope.register(unwrap(cutAll(solid as ValidSolid, cutters as ValidSolid[])));
}
