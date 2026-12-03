/**
 * A book box's base: the back cover and the page block that stands on it. It
 * is built in the assembled frame of `bookPlan`, which is also how it prints.
 *
 * The two are separate bodies that meet on the cover's inner face, so each can
 * take its own toolhead.
 */

import { cut, cutAll, cylinder, drawRoundedRectangle, fuse, translate, unwrap } from 'brepjs';
import type { DisposalScope, Shape3D, ValidSolid } from 'brepjs';
import { BOOK_HINGE_LEAF_EDGE_MM } from '@/shared/constants/bookFit';
import {
  BOOK_SNAP_ARM_WIDTH_MM,
  BOOK_SNAP_BARB_FLAT_MM,
  BOOK_SNAP_BARB_HEIGHT_MM,
  BOOK_SNAP_BARB_RAMP_DEG,
  BOOK_SNAP_POCKET_DEPTH_MM,
  BOOK_SNAP_POCKET_WIDTH_MM,
  BOOK_SNAP_ROOF_GAP_MM,
  BOOK_SNAP_SLIT_MM,
} from '@/shared/constants/bookShell';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import type { BookPlan, BookRect } from '@/shared/utils/bookPlan';
import { getPocketTemplate } from '../baseplatePockets';
import { COPLANAR_MARGIN } from '../generatorConstants';
import { sketch } from '../meshUtils';
import { dovetailRailSection } from './dovetailJoint';
import { boxBetween, polygon } from './solids';
import type { Point2 } from './solids';

const M = COPLANAR_MARGIN;
const POCKET_BATCH = 12;
/** Room under the barb's ramp, so the ramp never bears on the pocket's floor. */
const SNAP_POCKET_SLACK_MM = 0.5;

export interface BookBaseBodies {
  readonly cover: Shape3D;
  readonly pageBlock: Shape3D;
}

/** How tall the pocket in a snap arm is, roof to floor. */
export function bookSnapPocketHeightMm(): number {
  const ramp = BOOK_SNAP_BARB_HEIGHT_MM / Math.tan((BOOK_SNAP_BARB_RAMP_DEG * Math.PI) / 180);
  return BOOK_SNAP_ROOF_GAP_MM + BOOK_SNAP_BARB_FLAT_MM + ramp + SNAP_POCKET_SLACK_MM;
}

/**
 * A cover's outline as a prism: `rect` with its two fore-edge corners rounded
 * and its spine side square.
 */
export function buildCoverPrism(
  scope: DisposalScope,
  rect: BookRect,
  radius: number,
  zLo: number,
  zHi: number
): Shape3D {
  // Rounded all round and overlong toward the spine, then cut back square.
  const extra = 2 * radius + M;
  const width = rect.xMax - rect.xMin + extra;
  const depth = rect.yMax - rect.yMin;
  const flat = scope.register(
    sketch(drawRoundedRectangle(width, depth, radius), 'XY', zLo).extrude(zHi - zLo)
  );
  const placed = scope.register(
    translate(flat, [rect.xMax - width / 2, (rect.yMin + rect.yMax) / 2, 0])
  );
  const trim = scope.register(
    boxBetween([rect.xMin - extra - M, rect.yMin - M, zLo - M], [rect.xMin, rect.yMax + M, zHi + M])
  );
  return scope.register(unwrap(cut(placed as ValidSolid, trim as ValidSolid)));
}

function buildRail(scope: DisposalScope, plan: BookPlan, y: number, zLo: number): Shape3D {
  const face = plan.spine.innerX;
  const section = dovetailRailSection();
  const root = section[section.length - 1][0];
  // Rooted inside the wall, so the fuse has volume to work with.
  const outline: Point2[] = [
    [face + M, y - root],
    [face + M, y + root],
    ...[...section].reverse().map(([across, out]): Point2 => [face - out, y + across]),
  ];
  return scope.register(sketch(polygon(outline), 'XY', zLo).extrude(plan.rails.topZ - zLo));
}

function pocketCutters(scope: DisposalScope, plan: BookPlan): Shape3D[] {
  const cell = GRIDFINITY_SPEC.GRID_SIZE;
  return plan.cells.map((center) => {
    // Through the grid and on past the raw block's underside.
    const template = getPocketTemplate(cell, cell, true, 2 * M);
    try {
      return scope.register(translate(template, [center.x, center.y, plan.z.gridTop]));
    } finally {
      template.delete();
    }
  });
}

function snapCutters(scope: DisposalScope, plan: BookPlan): Shape3D[] {
  const { pageBlock, interior, snaps } = plan;
  const cutters: Shape3D[] = [];
  const armHalf = BOOK_SNAP_ARM_WIDTH_MM / 2;
  const pocketHalf = BOOK_SNAP_POCKET_WIDTH_MM / 2;
  for (const y of snaps.ys) {
    for (const side of [-1, 1] as const) {
      const near = y + side * armHalf;
      const far = y + side * (armHalf + BOOK_SNAP_SLIT_MM);
      cutters.push(
        scope.register(
          boxBetween(
            [pageBlock.xMin - M, Math.min(near, far), snaps.rootZ],
            [interior.xMin + M, Math.max(near, far), plan.z.wallTop + M]
          )
        )
      );
    }
    cutters.push(
      scope.register(
        boxBetween(
          [pageBlock.xMin - M, y - pocketHalf, snaps.catchZ - bookSnapPocketHeightMm()],
          [pageBlock.xMin + BOOK_SNAP_POCKET_DEPTH_MM, y + pocketHalf, snaps.catchZ]
        )
      )
    );
  }
  return cutters;
}

function buildPageBlock(scope: DisposalScope, plan: BookPlan): Shape3D {
  const { pageBlock, interior, hinge, magnets } = plan;
  const floorZ = plan.z.pocketFloor;
  const { wallTop, gridTop } = plan.z;

  let raw: Shape3D = scope.register(
    boxBetween(
      [pageBlock.xMin, pageBlock.yMin, floorZ - M],
      [pageBlock.xMax, pageBlock.yMax, wallTop]
    )
  );
  for (const y of plan.rails.ys) {
    // Starting at another height than the block, so the two never end on one plane.
    const rail = buildRail(scope, plan, y, floorZ - M / 2);
    raw = scope.register(unwrap(fuse(raw as ValidSolid, rail as ValidSolid)));
  }

  const pockets = pocketCutters(scope, plan);
  for (let i = 0; i < pockets.length; i += POCKET_BATCH) {
    raw = scope.register(
      unwrap(cutAll(raw as ValidSolid, pockets.slice(i, i + POCKET_BATCH) as ValidSolid[]))
    );
  }

  const cutters: Shape3D[] = [
    scope.register(
      boxBetween(
        [interior.xMin, interior.yMin, gridTop],
        [interior.xMax, interior.yMax, wallTop + M]
      )
    ),
    // Relief for the hinge barrel, which stands proud of the spine's inner face.
    scope.register(
      cylinder(BOOK_HINGE_LEAF_EDGE_MM, pageBlock.yMax - pageBlock.yMin + 2 * M, {
        at: [hinge.axisX, pageBlock.yMin - M, hinge.axisZ],
        axis: [0, 1, 0],
      })
    ),
    ...snapCutters(scope, plan),
    ...magnets.centers.map((center) =>
      scope.register(
        cylinder(magnets.boreDiameterMm / 2, magnets.pocketDepthMm + M, {
          at: [center.x, center.y, wallTop - magnets.pocketDepthMm],
          axis: [0, 0, 1],
        })
      )
    ),
    // The underside, cut last so it is one face through block and rails alike.
    scope.register(
      boxBetween(
        [plan.cover.xMin - M, pageBlock.yMin - M, floorZ - 2 * M],
        [pageBlock.xMax + M, pageBlock.yMax + M, floorZ]
      )
    ),
  ];
  return scope.register(unwrap(cutAll(raw as ValidSolid, cutters as ValidSolid[])));
}

/** Both bodies are registered on `scope`. */
export function buildBookBase(scope: DisposalScope, plan: BookPlan): BookBaseBodies {
  return {
    cover: buildCoverPrism(scope, plan.cover, plan.cornerRadiusMm, 0, plan.coverThicknessMm),
    pageBlock: buildPageBlock(scope, plan),
  };
}
