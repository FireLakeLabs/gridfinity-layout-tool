/**
 * A book box's lid and spine, built in the hinge frame of `bookPlan`: flat,
 * side by side, outer faces on the bed, which is how they print. The hinge
 * between them is printed in place.
 */

import { cutAll, cylinder, fuse, intersect, rotate, unwrap } from 'brepjs';
import type { DisposalScope, Shape3D, ValidSolid } from 'brepjs';
import { BOOK_HINGE_AXIS_Z_MM, BOOK_HINGE_KNUCKLE_RADIUS_MM } from '@/shared/constants/bookFit';
import {
  BOOK_LID_PANEL_DEPTH_MM,
  BOOK_LID_PANEL_RIB_MM,
  BOOK_LID_PANEL_RING_MM,
  BOOK_SNAP_BARB_FLAT_MM,
  BOOK_SNAP_BARB_HEIGHT_MM,
  BOOK_SNAP_BARB_RAMP_DEG,
  BOOK_SNAP_BARB_WIDTH_MM,
  BOOK_SNAP_ROOF_GAP_MM,
} from '@/shared/constants/bookShell';
import type { BookPlan, BookRect } from '@/shared/utils/bookPlan';
import { COPLANAR_MARGIN } from '../generatorConstants';
import { sketch } from '../meshUtils';
import { buildCoverPrism } from './bookBase';
import { buildHingedLeaf } from './coneHinge';
import type { ConeHingeSpec, HingeLeafSpec, HingeSide } from './coneHinge';
import { buildDovetailGrooveCutter } from './dovetailJoint';
import { boxBetween, polygon } from './solids';

const M = COPLANAR_MARGIN;
/** Past a rail's top, so the spine lands on the back cover and never on a rail. */
const GROOVE_END_SLACK_MM = 0.5;

export interface BookLidBodies {
  readonly cover: Shape3D;
  /** The inner panel: a ring inside the walls and a rib along every cell boundary. */
  readonly panel: Shape3D;
}

function hingeSpec(plan: BookPlan): ConeHingeSpec {
  return {
    yStart: plan.hinge.yStart,
    knuckleLengths: plan.hinge.knuckleLengths,
    clearanceMm: plan.hinge.clearanceMm,
  };
}

function leafSpec(plan: BookPlan, side: HingeSide, grow: number): HingeLeafSpec {
  return {
    side,
    thicknessMm: plan.coverThicknessMm,
    widthFromAxisMm: (side === 'lid' ? plan.lidLeafMm : plan.spineLeafMm) + grow,
    yLo: -plan.cover.yMax - grow,
    yHi: -plan.cover.yMin + grow,
  };
}

/** An assembled-frame rectangle of the closed lid, in the hinge frame. */
function lidRect(plan: BookPlan, rect: BookRect): BookRect {
  return {
    xMin: rect.xMin - plan.hinge.axisX,
    xMax: rect.xMax - plan.hinge.axisX,
    yMin: -rect.yMax,
    yMax: -rect.yMin,
  };
}

function buildLidCover(scope: DisposalScope, plan: BookPlan): Shape3D {
  const top = plan.coverThicknessMm;
  // Oversize, so the outline below is what cuts the fore-edge and both ends.
  const blank = buildHingedLeaf(scope, [hingeSpec(plan)], leafSpec(plan, 'lid', M));
  const reach = BOOK_HINGE_AXIS_Z_MM + BOOK_HINGE_KNUCKLE_RADIUS_MM;
  const outline = buildCoverPrism(
    scope,
    { xMin: -2 * reach, xMax: plan.lidLeafMm, yMin: -plan.cover.yMax, yMax: -plan.cover.yMin },
    plan.cornerRadiusMm,
    -M,
    reach + M
  );
  const shaped = scope.register(unwrap(intersect(blank as ValidSolid, outline as ValidSolid)));
  const { magnets } = plan;
  const pockets = magnets.centers.map((center) =>
    scope.register(
      cylinder(magnets.boreDiameterMm / 2, magnets.pocketDepthMm + M, {
        at: [center.x - plan.hinge.axisX, -center.y, top - magnets.pocketDepthMm],
        axis: [0, 0, 1],
      })
    )
  );
  return scope.register(unwrap(cutAll(shaped, pockets)));
}

/** Where the panel's windows end along one axis: a ring at each end, a rib at each boundary. */
function windowSpans(
  lo: number,
  hi: number,
  ribs: readonly number[]
): readonly (readonly [number, number])[] {
  const edges = [lo + BOOK_LID_PANEL_RING_MM, hi - BOOK_LID_PANEL_RING_MM];
  const cuts = [...ribs].sort((a, b) => a - b);
  const spans: [number, number][] = [];
  let start = edges[0];
  for (const rib of cuts) {
    spans.push([start, rib - BOOK_LID_PANEL_RIB_MM / 2]);
    start = rib + BOOK_LID_PANEL_RIB_MM / 2;
  }
  spans.push([start, edges[1]]);
  return spans.filter(([a, b]) => b - a > M);
}

function buildLidPanel(scope: DisposalScope, plan: BookPlan): Shape3D {
  const zLo = plan.coverThicknessMm;
  const zHi = zLo + BOOK_LID_PANEL_DEPTH_MM;
  const rect = lidRect(plan, plan.panel);
  const slab = scope.register(boxBetween([rect.xMin, rect.yMin, zLo], [rect.xMax, rect.yMax, zHi]));
  const xs = windowSpans(
    rect.xMin,
    rect.xMax,
    plan.ribXs.map((x) => x - plan.hinge.axisX)
  );
  const ys = windowSpans(
    rect.yMin,
    rect.yMax,
    plan.ribYs.map((y) => -y)
  );
  const windows = xs.flatMap(([x0, x1]) =>
    ys.map(([y0, y1]) => scope.register(boxBetween([x0, y0, zLo - M], [x1, y1, zHi + M])))
  );
  return scope.register(unwrap(cutAll(slab as ValidSolid, windows as ValidSolid[])));
}

/** Both bodies are registered on `scope`. */
export function buildBookLid(scope: DisposalScope, plan: BookPlan): BookLidBodies {
  return { cover: buildLidCover(scope, plan), panel: buildLidPanel(scope, plan) };
}

/**
 * The barb that drops into a snap arm's pocket. Its flat top faces the hinge,
 * which is up in the assembled book, and its ramp leads as the spine slides
 * down. `y` is in the hinge frame.
 */
function buildBarb(scope: DisposalScope, plan: BookPlan, y: number): Shape3D {
  const face = plan.coverThicknessMm;
  const tip = face + BOOK_SNAP_BARB_HEIGHT_MM;
  const catchX = plan.snaps.catchZ - BOOK_SNAP_ROOF_GAP_MM - plan.hinge.axisZ;
  const slope = Math.tan((BOOK_SNAP_BARB_RAMP_DEG * Math.PI) / 180);
  const flatEnd = catchX - BOOK_SNAP_BARB_FLAT_MM;
  // The ramp runs on down into the slab, so it crosses the slab's face mid-face.
  const section = polygon([
    [catchX, face - M],
    [catchX, tip],
    [flatEnd, tip],
    [flatEnd - (BOOK_SNAP_BARB_HEIGHT_MM + M) / slope, face - M],
  ]);
  const half = BOOK_SNAP_BARB_WIDTH_MM / 2;
  // An XZ sketch at origin o extrudes over y from −o − length to −o.
  return scope.register(sketch(section, 'XZ', -(y + half)).extrude(2 * half));
}

/** The result is registered on `scope`. */
export function buildBookSpine(scope: DisposalScope, plan: BookPlan): Shape3D {
  const top = plan.coverThicknessMm;
  let solid = buildHingedLeaf(scope, [hingeSpec(plan)], leafSpec(plan, 'spine', 0));
  for (const y of plan.snaps.ys) {
    const barb = buildBarb(scope, plan, -y);
    solid = scope.register(unwrap(fuse(solid as ValidSolid, barb as ValidSolid)));
  }
  // A rail's top in the hinge frame, where the assembled Z runs along X.
  const grooveEnd = plan.rails.topZ + GROOVE_END_SLACK_MM - plan.hinge.axisZ;
  const grooves = plan.rails.ys.map((y) => {
    // Built along Y and turned a quarter, which carries (x, y) to (−y, x).
    const along = buildDovetailGrooveCutter(scope, {
      centerX: -y,
      topZ: top,
      // The cutter overshoots both ends. The far one is the spine's open edge;
      // this one has to stop where the groove does.
      yLo: -grooveEnd + M,
      yHi: plan.spineLeafMm,
      clearanceMm: plan.fit.dovetailClearanceMm,
    });
    return scope.register(rotate(along, 90, { at: [0, 0, 0], axis: [0, 0, 1] }));
  });
  return scope.register(unwrap(cutAll(solid as ValidSolid, grooves as ValidSolid[])));
}
