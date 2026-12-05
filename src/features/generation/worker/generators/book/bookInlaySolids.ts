import { compound, cutAll, intersect, mirror, rotate, translate, unwrap } from 'brepjs';
import type { DisposalScope, Shape3D, ValidSolid } from 'brepjs';
import type { BookBodyRole } from '@/shared/types/book';
import { DEFAULT_TEXT_STYLE_DEFAULTS } from '@/shared/types/bin';
import type { BookInlay, BookInkRole, BookTypeInlay } from '@/shared/utils/bookInlays';
import { planBookInlays } from '@/shared/utils/bookInlays';
import { bookDecorationIndex, bookInkToolhead, bookOutlineRole } from '@/shared/utils/bookBodies';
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
  bottom: number,
  top = plan.inlayDepthMm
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
    const depth = top - bottom;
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
  inks: Map<BookInkRole, Shape3D>,
  roles: ReadonlySet<BookBodyRole>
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
  const raw = new Map<BookInkRole, Shape3D>();
  const prism = (inlay: BookInlay, bottom: number, top = plan.inlayDepthMm) => {
    if (inlay.kind === 'shape') return ornamentPrisms(scope, plan, inlay, bottom, top);
    let shape = raw.get(inlay.role);
    if (!shape) {
      shape = letteringPrism(scope, plan, inlay);
      raw.set(inlay.role, shape);
    }
    if (top > plan.inlayDepthMm) return [shape];
    return [scope.register(unwrap(intersect(shape, bottom === 0 ? inkClip : cutClip)))];
  };
  const subtract = (solid: Shape3D, regions: Shape3D[]) =>
    regions.length ? scope.register(unwrap(cutAll(solid as ValidSolid, regions))) : solid;
  const cutters: Shape3D[] = [];
  for (const inlay of inlays) {
    if (inlay.kind === 'shape' && inlay.panelOuter) {
      const index = bookDecorationIndex(inlay.role);
      if (index === null) throw new Error('Missing panel index');
      const outlineRole = bookOutlineRole(index);
      const rim = inlays.find((ink) => ink.role === outlineRole);
      const children = inlays.filter((ink) => ink.panelHost === inlay.role);
      const fill = rim ? inlay : { ...inlay, regions: [inlay.panelOuter] };
      if (roles.has(inlay.role)) {
        const cut = children.flatMap((child) => prism(child, -M, plan.inlayDepthMm + M));
        inks.set(inlay.role, subtract(prism(fill, 0)[0], cut));
        const coverCutter =
          rim && roles.has(outlineRole) ? { ...inlay, regions: [inlay.panelOuter] } : fill;
        cutters.push(
          subtract(
            prism(coverCutter, -M)[0],
            children
              .filter((child) => !roles.has(child.role))
              .flatMap((child) => prism(child, -2 * M, plan.inlayDepthMm + M))
          )
        );
      }
      if (rim && roles.has(outlineRole)) {
        inks.set(outlineRole, prism(rim, 0)[0]);
        if (!roles.has(inlay.role)) cutters.push(...prism(rim, -M));
      }
      continue;
    }
    if (inlay.role.startsWith('outline:') || !roles.has(inlay.role)) continue;
    const solids = prism(inlay, 0);
    inks.set(inlay.role, solids.length === 1 ? solids[0] : scope.register(compound(solids)));
    if (
      !inlay.panelHost ||
      bookInkToolhead(plan.structure, inlay.panelHost) === plan.structure.toolheads[inlay.face]
    ) {
      cutters.push(...prism(inlay, -M));
    }
  }
  return subtract(host, cutters);
}
