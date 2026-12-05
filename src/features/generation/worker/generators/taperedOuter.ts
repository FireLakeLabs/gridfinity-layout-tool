/**
 * Bottom-band outer-wall taper for drawer-fit "curved" bins.
 *
 * Builds the bin's hollow body when a taper applies: the wall is full-width at
 * the rim and, over `taper.bandHeight` (clamped to the wall height), angles
 * inward on each tapered side toward the nominal footprint. The outer body and
 * the inner cavity are each a ruled multi-section loft (the same idiom as the
 * socket profile) and the cavity is `cut` from the outer — NOT `shell()`, which
 * is unreliable on a non-prismatic (tapered) solid. Because both surfaces carry
 * the same per-side inset, wall thickness stays uniform.
 *
 * Chamfer uses two band sections (a straight facet); fillet samples a concave
 * quarter-ellipse. Sections at/above the band repeat the rim, so the upper wall
 * is a straight prism and the top rim stays full-size — the stacking lip seats
 * there untouched.
 */

import { drawRoundedRectangle, cut, unwrap } from 'brepjs';
import type { Shape3D, Sketch, ValidSolid, DisposalScope } from 'brepjs';
import { BOX_CORNER_RADIUS, COPLANAR_MARGIN, safeSectionRect } from './generatorTypes';
import { taperInsetAt } from './overhang';
import type { ResolvedTaper } from './overhang';

const FILLET_SECTION_MM = 2.5;
const FILLET_SECTIONS_MIN = 6;
const FILLET_SECTIONS_MAX = 16;

/**
 * The two ruled lofts the tapered body is composed from, both registered with
 * the caller's scope.
 *
 * `outer` is the tapered solid; `cavity` is the inner envelope, i.e. the most
 * material any hollow may claim. A single-compartment bin is just
 * `outer - cavity`; a multi-compartment one clips each compartment against
 * `cavity` before cutting, so its walls keep `wallThickness` against a wall
 * that narrows below them.
 */
export interface TaperedLofts {
  readonly outer: Shape3D;
  readonly cavity: Shape3D;
  /**
   * The cavity's narrowest cross-section, at the floor where the inset is
   * greatest. A compartment whose footprint fits inside this never meets the
   * tapered wall at any height, so it can be cut unclipped — which matters:
   * the clip is a boolean per compartment, and on a 12x12 grid clipping all of
   * them took generation past its timeout.
   */
  readonly narrowestInner: { minX: number; maxX: number; minY: number; maxY: number };
}

/**
 * The heights, measured up from the body bottom, at which the tapered body's
 * lofts take a section. Between two of them the wall is the straight chord, so
 * anything that has to sit on or inside the wall follows these same nodes.
 */
export function taperBandLevels(
  taper: ResolvedTaper,
  wallHeight: number,
  wallThickness: number
): readonly number[] {
  const band = Math.min(taper.bandHeight, wallHeight);

  // Chamfer is linear, so it needs only the band break; fillet samples the
  // curve, finely enough that a tall band doesn't read as facets. Every loft of
  // one taper takes these same levels: for the nonlinear fillet, two lofts
  // sampled at different heights have non-parallel piecewise-linear faces, and
  // the wall between them comes out uneven.
  const filletSections = Math.min(
    FILLET_SECTIONS_MAX,
    Math.max(FILLET_SECTIONS_MIN, Math.ceil(band / FILLET_SECTION_MM))
  );
  const curveLevels =
    taper.profile === 'chamfer'
      ? [0, band]
      : Array.from({ length: filletSections + 1 }, (_, i) => (band * i) / filletSections);

  // The floor plane must be one of the shared nodes: it is where the cavity loft
  // starts, and a concave fillet bulges outside its own chord — so with no outer
  // section there, the cavity comes out wider than the wall it sits in and cuts a
  // slot clean through (~1.9mm past a 1.2mm wall on a 30mm band). Chamfer is
  // linear, so its chord is already exact.
  return taper.profile !== 'chamfer' && wallThickness > 1e-6 && wallThickness < band
    ? [...curveLevels, wallThickness].sort((a, b) => a - b)
    : curveLevels;
}

function sectionRect(
  outerW: number,
  outerD: number,
  shrink: number,
  left: number,
  right: number,
  front: number,
  back: number
) {
  return {
    ...safeSectionRect(
      outerW - left - right - 2 * shrink,
      outerD - front - back - 2 * shrink,
      BOX_CORNER_RADIUS - shrink
    ),
    x: (left - right) / 2,
    y: (front - back) / 2,
  };
}

export function taperedInnerBounds(
  outerW: number,
  outerD: number,
  wallHeight: number,
  wallThickness: number,
  taper: ResolvedTaper,
  z: number
) {
  const levels = taperBandLevels(taper, wallHeight, wallThickness);
  const upper = levels.findIndex((level) => level >= z);
  const hi = upper < 0 ? levels[levels.length - 1] : levels[upper];
  const lo = upper > 0 ? levels[upper - 1] : hi;
  const fraction = hi > lo ? (z - lo) / (hi - lo) : 0;
  const inset = (side: number) =>
    taperInsetAt(taper, side, lo, wallHeight) * (1 - fraction) +
    taperInsetAt(taper, side, hi, wallHeight) * fraction;
  const { width, depth, x, y } = sectionRect(
    outerW,
    outerD,
    wallThickness,
    inset(taper.left),
    inset(taper.right),
    inset(taper.front),
    inset(taper.back)
  );
  return { minX: x - width / 2, maxX: x + width / 2, minY: y - depth / 2, maxY: y + depth / 2 };
}

/**
 * The band sampler shared by every loft cut from one taper.
 *
 * Callers must take their z-levels from `bandLevels` rather than subdividing
 * again: a concave fillet bulges outside its own chord, so two lofts sampled at
 * different heights end up with non-parallel piecewise-linear faces and the
 * inner one breaches the outer.
 */
interface TaperSampler {
  /** `taper.bandHeight` clamped to the wall. */
  /** The shared z-nodes spanning the band, ascending. */
  readonly bandLevels: readonly number[];
  readonly loft: (zs: readonly number[], shrink: number) => Shape3D;
}

function taperSampler(
  outerW: number,
  outerD: number,
  wallHeight: number,
  wallThickness: number,
  taper: ResolvedTaper,
  offX: number,
  offY: number
): TaperSampler {
  const insetAt = (side: number, z: number): number => taperInsetAt(taper, side, z, wallHeight);

  // A rounded-rect section at height z, shrunk uniformly by `shrink` (0 for the
  // outer body, `wallThickness` for the inner cavity).
  const section = (z: number, shrink: number): Sketch => {
    const { width, depth, radius, x, y } = sectionRect(
      outerW,
      outerD,
      shrink,
      insetAt(taper.left, z),
      insetAt(taper.right, z),
      insetAt(taper.front, z),
      insetAt(taper.back, z)
    );
    return drawRoundedRectangle(width, depth, radius)
      .translate(offX + x, offY + y)
      .sketchOnPlane('XY', z) as Sketch;
  };

  const bandLevels = taperBandLevels(taper, wallHeight, wallThickness);

  const loft = (zs: readonly number[], shrink: number): Shape3D => {
    const uniq = zs.filter((z, i) => i === 0 || z - zs[i - 1] > 1e-6);
    const sections = uniq.map((z) => section(z, shrink));
    return sections[0].loftWith(sections.slice(1), { ruled: true });
  };

  return { bandLevels, loft };
}

export function buildTaperedLofts(
  scope: DisposalScope,
  outerW: number,
  outerD: number,
  wallHeight: number,
  wallThickness: number,
  taper: ResolvedTaper,
  offX: number,
  offY: number
): TaperedLofts {
  const { bandLevels, loft } = taperSampler(
    outerW,
    outerD,
    wallHeight,
    wallThickness,
    taper,
    offX,
    offY
  );

  // Outer runs floor→rim. The cavity reuses the shared band nodes above the
  // floor (keeping its face parallel to the outer), starts a floor-thickness up,
  // and overshoots the top so the cut opens the rim.
  const outer = scope.register(loft([...bandLevels, wallHeight], 0));
  const cavity = scope.register(
    loft(
      [wallThickness, ...bandLevels.filter((z) => z > wallThickness), wallHeight + COPLANAR_MARGIN],
      wallThickness
    )
  );
  const inner = taperedInnerBounds(outerW, outerD, wallHeight, wallThickness, taper, wallThickness);
  return {
    outer,
    cavity,
    narrowestInner: {
      minX: inner.minX + offX,
      maxX: inner.maxX + offX,
      minY: inner.minY + offY,
      maxY: inner.maxY + offY,
    },
  };
}

/**
 * The tapered outer body alone, floor→rim, with nothing removed.
 *
 * This is the whole body for a solid bin: there is no cavity to cut, so
 * the loft that {@link buildTaperedLofts} would discard is never built.
 *
 * `zTop` may exceed the wall, which makes it a clip for anything that has to
 * stay inside the body's outline below the rim and inside the rim above it.
 */
export function buildTaperedOuter(
  scope: DisposalScope,
  outerW: number,
  outerD: number,
  wallHeight: number,
  wallThickness: number,
  taper: ResolvedTaper,
  offX: number,
  offY: number,
  zTop = wallHeight
): Shape3D {
  const { bandLevels, loft } = taperSampler(
    outerW,
    outerD,
    wallHeight,
    wallThickness,
    taper,
    offX,
    offY
  );
  return scope.register(loft([...bandLevels, zTop], 0));
}

/**
 * The inner envelope as a standalone solid spanning z=0→`zTop`: the most
 * material any hollow may claim, at every height.
 *
 * Unlike {@link buildTaperedLofts}'s `cavity` this reaches the floor plane, so
 * it can serve as a clip boundary for tools that start at z=0 — a solid bin's
 * cutout pockets. Clipping against it is what keeps `wallThickness` of
 * material outside every pocket: the stored overhang is rim-anchored, so a
 * pocket flush with the interior edge has only `wallThickness - flare` left at
 * the floor, which goes negative for any flare wider than the wall.
 *
 * `zTop` may exceed the wall — sections at/above the band repeat, so the loft
 * is prismatic up there and embossed text clips the same as it always did.
 *
 * `grow` widens the envelope by that much on every side (a smaller inset from
 * the outer wall). A feature welded into the wall by a small penetration clips
 * against `grow = penetration` so the taper trims its outward overshoot without
 * shaving the weld overlap; it stays inside the wall as long as
 * `grow < wallThickness`.
 */
export function buildTaperedInnerEnvelope(
  outerW: number,
  outerD: number,
  wallHeight: number,
  wallThickness: number,
  taper: ResolvedTaper,
  zTop: number,
  offX: number,
  offY: number,
  grow = 0
): Shape3D {
  const { bandLevels, loft } = taperSampler(
    outerW,
    outerD,
    wallHeight,
    wallThickness,
    taper,
    offX,
    offY
  );
  return loft([...bandLevels.filter((z) => z < zTop), zTop], wallThickness - grow);
}

/** Hollow tapered body for a single-cavity bin: the whole inner envelope removed. */
export function buildTaperedBox(
  scope: DisposalScope,
  outerW: number,
  outerD: number,
  wallHeight: number,
  wallThickness: number,
  taper: ResolvedTaper,
  offX: number,
  offY: number
): Shape3D {
  const { outer, cavity } = buildTaperedLofts(
    scope,
    outerW,
    outerD,
    wallHeight,
    wallThickness,
    taper,
    offX,
    offY
  );
  return unwrap(cut(outer as ValidSolid, cavity as ValidSolid));
}
