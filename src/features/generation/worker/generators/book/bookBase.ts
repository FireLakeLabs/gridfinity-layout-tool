/**
 * A book box's base: the back cover and the page block that stands on it. It
 * is built in the assembled frame of `bookPlan`, which is also how it prints.
 *
 * The two are separate bodies that meet on the cover's inner face, so each can
 * take its own toolhead.
 */

import { cutAll, cylinder, translate, unwrap } from 'brepjs';
import type { DisposalScope, Shape3D, ValidSolid } from 'brepjs';
import type { BookPlan } from '@/shared/utils/bookPlan';
import { getPocketTemplate } from '../baseplatePockets';
import { COPLANAR_MARGIN } from '../generatorConstants';
import { buildHingedPlate } from './pinHinge';
import type { HingedEdge, KnuckleOwner } from './pinHinge';
import { cutPageTexture } from './bookTexture';
import { addLatchProfile } from './bookLatch';
import { boxBetween } from './solids';

const M = COPLANAR_MARGIN;
const POCKET_BATCH = 12;

export interface BookBaseBodies {
  readonly cover: Shape3D;
  readonly pageBlock: Shape3D;
}

/**
 * One of a book's hinges as a plate sees it. `headSign` is which way the head
 * lies along the plate's Y: the pin goes in at the head, so a standing book
 * holds it on its seat.
 */
export function bookHingedEdge(
  plan: BookPlan,
  owner: KnuckleOwner,
  axisX: number,
  headSign: 1 | -1
): HingedEdge {
  const { hinge } = plan;
  return {
    axisX,
    owner,
    // The knuckles are equal and the cover is centred, so the layout reads the same both ways.
    hinge: {
      yStart: hinge.yStart,
      knuckleLengths: hinge.knuckleLengths,
      gapMm: hinge.knuckleGapMm,
      boreDiameterMm: hinge.boreDiameterMm,
    },
    pinEntry: headSign,
  };
}

function buildBackCover(scope: DisposalScope, plan: BookPlan): Shape3D {
  const cover = buildHingedPlate(scope, {
    thicknessMm: plan.coverThicknessMm,
    yLo: plan.cover.yMin,
    yHi: plan.cover.yMax,
    left: bookHingedEdge(plan, 'cover', plan.hinge.axisX, 1),
    right: { x: plan.cover.xMax, cornerRadiusMm: plan.cornerRadiusMm },
    // The page block's spine wall stands on this edge.
    roundInnerLeafEdge: false,
  });
  const { centers, boreDiameterMm, pocketDepthMm } = plan.binMagnets;
  if (centers.length === 0) return cover;
  return cutBatches(
    scope,
    cover,
    centers.map(({ x, y }) =>
      scope.register(
        cylinder(boreDiameterMm / 2, pocketDepthMm + M, {
          at: [x, y, plan.z.pocketFloor - pocketDepthMm],
          axis: [0, 0, 1],
        })
      )
    )
  );
}

function pocketCutters(scope: DisposalScope, plan: BookPlan): Shape3D[] {
  return plan.cells.map((center) => {
    // Through the grid and on past the raw block's underside.
    const template = getPocketTemplate(plan.cellMm, plan.cellMm, true, 2 * M);
    try {
      return scope.register(translate(template, [center.x, center.y, plan.z.gridTop]));
    } finally {
      template.delete();
    }
  });
}

function cutBatches(scope: DisposalScope, body: Shape3D, cutters: Shape3D[]): Shape3D {
  let result = body;
  for (let i = 0; i < cutters.length; i += POCKET_BATCH) {
    result = scope.register(
      unwrap(cutAll(result as ValidSolid, cutters.slice(i, i + POCKET_BATCH) as ValidSolid[]))
    );
  }
  return result;
}

function buildPageBlock(scope: DisposalScope, plan: BookPlan): Shape3D {
  const { pageBlock, interior, magnets } = plan;
  const floorZ = plan.z.pocketFloor;
  const { wallTop, gridTop } = plan.z;

  const raw = scope.register(
    boxBetween(
      [pageBlock.xMin, pageBlock.yMin, floorZ - M],
      [pageBlock.xMax, pageBlock.yMax, wallTop]
    )
  );

  const pocketed = cutBatches(scope, raw, pocketCutters(scope, plan));

  const cutters: Shape3D[] = [
    scope.register(
      boxBetween(
        [interior.xMin, interior.yMin, gridTop],
        [interior.xMax, interior.yMax, wallTop + M]
      )
    ),
    ...magnets.centers.map((center) =>
      scope.register(
        cylinder(magnets.boreDiameterMm / 2, magnets.pocketDepthMm + M, {
          at: [center.x, center.y, wallTop - magnets.pocketDepthMm],
          axis: [0, 0, 1],
        })
      )
    ),
    // The underside, cut last so it is one face through the block and every pocket.
    scope.register(
      boxBetween(
        [pageBlock.xMin - M, pageBlock.yMin - M, floorZ - 2 * M],
        [pageBlock.xMax + M, pageBlock.yMax + M, floorZ]
      )
    ),
  ];
  return scope.register(unwrap(cutAll(pocketed as ValidSolid, cutters as ValidSolid[])));
}

/** Both bodies are registered on `scope`. */
export function buildBookBase(scope: DisposalScope, plan: BookPlan): BookBaseBodies {
  const pageBlock = cutPageTexture(scope, plan, buildPageBlock(scope, plan));
  return {
    cover: buildBackCover(scope, plan),
    pageBlock: plan.latch ? addLatchProfile(scope, pageBlock, plan.latch.spring) : pageBlock,
  };
}
