import { compound, cutAll, intersect, mirror, rotate, translate, unwrap } from 'brepjs';
import type { DisposalScope, Shape3D, ValidSolid } from 'brepjs';
import { DEFAULT_TEXT_STYLE_DEFAULTS } from '@/shared/types/bin';
import type { BookInlay, BookInkRole, BookTypeInlay } from '@/shared/utils/bookInlays';
import { planBookInlays } from '@/shared/utils/bookInlays';
import { jacketToPrint } from '@/shared/utils/bookJacketPlan';
import type { BookPlan } from '@/shared/utils/bookPlan';
import { COPLANAR_MARGIN as M } from '../generatorConstants';
import { buildTextSolid, getTypeMeasurer } from '../textBuilder';
import { boxBetween, polygon } from './solids';

export function validateBookInlays(plan: BookPlan): readonly BookInlay[] {
  const { inlays, issues } = planBookInlays(plan, getTypeMeasurer());
  const invalid = Object.entries(issues).flatMap(([role, issue]) =>
    issue
      ? [`${role} (${typeof issue === 'string' ? issue : `thin stroke in "${issue.glyph}"`})`]
      : []
  );
  if (invalid.length) throw new Error(`The book has unprintable inlays: ${invalid.join(', ')}`);
  return inlays;
}

function letteringPrism(scope: DisposalScope, plan: BookPlan, inlay: BookTypeInlay): Shape3D {
  const { type, face, turn } = inlay;
  const host = plan.jacket.faces[face];
  const center = jacketToPrint(host, inlay.center);
  const depth = plan.inlayDepthMm;
  const prism = buildTextSolid(scope, {
    text: inlay.text,
    style: { ...DEFAULT_TEXT_STYLE_DEFAULTS, mode: 'engrave', cutProfile: 'straight' },
    availW: turn ? host.height : host.width,
    availD: turn ? host.width : host.height,
    centerX: -(type.minX + type.maxX) / 2,
    centerY: -(type.minY + type.maxY) / 2,
    topZ: depth + M,
    depth: depth + 3 * M,
    hostThickness: plan.coverThicknessMm,
    plan: type,
  });
  if (!prism) throw new Error('The book inlay has no glyph solid');
  const mirrored = scope.register(mirror(prism.solid, { normal: [0, 1, 0] }));
  const angle = turn + (host.sign === -1 ? 180 : 0);
  const turned =
    angle === 0 ? mirrored : scope.register(rotate(mirrored, angle, { axis: [0, 0, 1] }));
  return scope.register(translate(turned, [center.x, center.y, 0]));
}

function ornamentPrisms(
  scope: DisposalScope,
  plan: BookPlan,
  inlay: Extract<BookInlay, { kind: 'shape' }>,
  bottom: number
): Shape3D[] {
  const face = plan.jacket.faces[inlay.face];
  return inlay.regions.map(({ outer, holes }) => {
    const prism = (ring: typeof outer, z: number, height: number) =>
      scope.register(
        polygon(
          ring.map((point) => {
            const { x, y } = jacketToPrint(face, point);
            return [x, y];
          })
        )
          .sketchOnPlane('XY', z)
          .extrude(height)
      ) as ValidSolid;
    const depth = plan.inlayDepthMm - bottom;
    const solid = prism(outer, bottom, depth);
    return holes.length === 0
      ? solid
      : scope.register(
          unwrap(
            cutAll(
              solid,
              holes.map((hole) => prism(hole, bottom - M, depth + 2 * M))
            )
          )
        );
  });
}

export function cutBookInlays(
  scope: DisposalScope,
  plan: BookPlan,
  host: Shape3D,
  inlays: readonly BookInlay[],
  inks: Map<BookInkRole, Shape3D>
): Shape3D {
  if (!inlays.length) return host;
  const clip = (bottom: number) =>
    scope.register(
      boxBetween(
        [-plan.closedSizeMm.x - plan.closedSizeMm.z, plan.cover.yMin - M, bottom],
        [plan.coverLeafMm + M, plan.cover.yMax + M, plan.inlayDepthMm]
      )
    ) as ValidSolid;
  const inkClip = clip(0);
  const cutClip = clip(-M);
  const cutters = inlays.flatMap((inlay) => {
    if (inlay.kind === 'shape') {
      const solids = ornamentPrisms(scope, plan, inlay, 0);
      inks.set(inlay.role, solids.length === 1 ? solids[0] : scope.register(compound(solids)));
      return ornamentPrisms(scope, plan, inlay, -M);
    }
    const prism = letteringPrism(scope, plan, inlay);
    inks.set(inlay.role, scope.register(unwrap(intersect(prism, inkClip))));
    return [scope.register(unwrap(intersect(prism, cutClip)))];
  });
  return scope.register(unwrap(cutAll(host as ValidSolid, cutters)));
}
