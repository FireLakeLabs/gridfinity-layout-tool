import { cutAll, intersect, mirror, rotate, translate, unwrap } from 'brepjs';
import type { DisposalScope, Shape3D, ValidSolid } from 'brepjs';
import { DEFAULT_TEXT_STYLE_DEFAULTS } from '@/shared/types/bin';
import type { BookTextRole } from '@/shared/types/book';
import type { BookInlay } from '@/shared/utils/bookInlays';
import { planBookInlays } from '@/shared/utils/bookInlays';
import type { BookPlan } from '@/shared/utils/bookPlan';
import { COPLANAR_MARGIN } from '../generatorConstants';
import { buildTextSolid, getTypeMeasurer } from '../textBuilder';
import { boxBetween } from './solids';

export function validateBookInlays(plan: BookPlan): readonly BookInlay[] {
  const { inlays, issues } = planBookInlays(plan, getTypeMeasurer());
  if (Object.keys(issues).length) throw new Error('The book has unprintable inlay text');
  return inlays;
}

export function cutBookInlays(
  scope: DisposalScope,
  plan: BookPlan,
  host: Shape3D,
  inlays: readonly BookInlay[],
  inks: Map<BookTextRole, Shape3D>
): Shape3D {
  if (!inlays.length) return host;
  const depth = plan.inlayDepthMm;
  const margin = COPLANAR_MARGIN;
  const clip = (bottom: number) =>
    scope.register(
      boxBetween(
        [-plan.closedSizeMm.z - margin, plan.cover.yMin - margin, bottom],
        [plan.coverLeafMm + margin, plan.cover.yMax + margin, depth]
      )
    ) as ValidSolid;
  const inkClip = clip(0);
  const cutClip = clip(-margin);
  const cutters = inlays.map(({ role, type, slot }) => {
    const prism = buildTextSolid(scope, {
      text: plan.structure.text[role].text,
      style: { ...DEFAULT_TEXT_STYLE_DEFAULTS, mode: 'engrave', cutProfile: 'straight' },
      availW: slot.widthMm,
      availD: slot.heightMm,
      centerX: -(type.minX + type.maxX) / 2,
      centerY: -(type.minY + type.maxY) / 2,
      topZ: depth + margin,
      depth: depth + 3 * margin,
      hostThickness: plan.coverThicknessMm,
      plan: type,
    });
    if (!prism) throw new Error('The book inlay has no glyph solid');

    // The reader looks at the bed face from below, with the book's head up.
    const reflected = scope.register(mirror(prism.solid, { normal: [0, 1, 0] }));
    const turned =
      slot.angleDeg === 0
        ? reflected
        : scope.register(rotate(reflected, slot.angleDeg, { axis: [0, 0, 1] }));
    const placed = scope.register(translate(turned, [slot.center.x, slot.center.y, 0]));
    inks.set(role, scope.register(unwrap(intersect(placed, inkClip))));
    return scope.register(unwrap(intersect(placed, cutClip)));
  });
  return scope.register(unwrap(cutAll(host as ValidSolid, cutters)));
}
