/**
 * A book box's lid and spine, each built flat with its outer face on the bed,
 * which is how it prints, in the frames `bookPlan` describes. A filament pin
 * joins the spine to the lid, and another joins it to the base.
 */

import { cut, cutAll, cylinder, unwrap } from 'brepjs';
import type { DisposalScope, Shape3D, ValidSolid } from 'brepjs';
import {
  BOOK_LID_PANEL_DEPTH_MM,
  BOOK_LID_PANEL_RIB_MM,
  BOOK_LID_PANEL_RING_MM,
} from '@/shared/constants/bookShell';
import type { BookPlan, BookRect } from '@/shared/utils/bookPlan';
import { COPLANAR_MARGIN } from '../generatorConstants';
import { bookHingedEdge } from './bookBase';
import { buildHingedPlate } from './pinHinge';
import { buildLatchProfile } from './bookLatch';
import { boxBetween } from './solids';

const M = COPLANAR_MARGIN;

export interface BookLidBodies {
  readonly cover: Shape3D;
  /** The inner panel: a ring inside the walls and a rib along every cell boundary. */
  readonly panel: Shape3D;
}

/** An assembled-frame rectangle of the closed lid, in the lid's own frame. */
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
  const plate = buildHingedPlate(scope, {
    thicknessMm: top,
    yLo: -plan.cover.yMax,
    yHi: -plan.cover.yMin,
    left: bookHingedEdge(plan, 'cover', 0, -1),
    right: { x: plan.coverLeafMm, cornerRadiusMm: plan.cornerRadiusMm },
    roundInnerLeafEdge: true,
  });
  const { magnets } = plan;
  const pockets = magnets.centers.map((center) =>
    scope.register(
      cylinder(magnets.boreDiameterMm / 2, magnets.pocketDepthMm + M, {
        at: [center.x - plan.hinge.axisX, -center.y, top - magnets.pocketDepthMm],
        axis: [0, 0, 1],
      })
    )
  );
  const cover = pockets.length
    ? scope.register(unwrap(cutAll(plate as ValidSolid, pockets)))
    : plate;
  return plan.latch
    ? scope.register(
        unwrap(
          cut(cover as ValidSolid, buildLatchProfile(scope, plan.latch.catchCut) as ValidSolid)
        )
      )
    : cover;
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

/** The result is registered on `scope`. */
export function buildBookSpine(scope: DisposalScope, plan: BookPlan): Shape3D {
  return buildHingedPlate(scope, {
    thicknessMm: plan.coverThicknessMm,
    yLo: -plan.cover.yMax,
    yHi: -plan.cover.yMin,
    left: bookHingedEdge(plan, 'spine', -plan.spineSpanMm, -1),
    right: bookHingedEdge(plan, 'spine', 0, -1),
    roundInnerLeafEdge: true,
  });
}
