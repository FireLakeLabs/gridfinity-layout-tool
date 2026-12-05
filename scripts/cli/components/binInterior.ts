import type { BinParams } from '@/shared/types/bin';
import { buildOverrideLookup, isNestingBase } from '@/shared/types/bin';
import { isPartialMask } from '@/shared/utils/cellMask';
import {
  cavityCorners,
  cavitySpan,
} from '@/features/generation/worker/generators/compartmentCavities';
import { compartmentsAreRectangular } from '@/features/generation/worker/generators/compartmentBuilder';
import { resolveFloorRaises } from '@/features/generation/worker/generators/floorRaisePlan';
import { deriveDimensions } from '@/features/generation/worker/generators/pipeline/context';

export function binCavityMm(params: BinParams, dim = deriveDimensions(params, true)) {
  if (dim.solid || dim.isTile || dim.isSpacer) return null;
  return {
    width: dim.innerW,
    depth: dim.innerD,
    height:
      dim.liteFloorOpen || isNestingBase(params.base)
        ? null
        : Math.max(0, dim.interiorHeight + dim.collarHeight - dim.floorThickness),
  };
}

export function binInterior(params: BinParams, dim: ReturnType<typeof deriveDimensions>) {
  const insideMm = binCavityMm(params, dim);
  if (!insideMm || dim.isSlotted || isNestingBase(params.base) || isPartialMask(params.cellMask))
    return { insideMm, compartments: [] };

  const { cells, dividerOverrides } = params.compartments;
  const overrides = buildOverrideLookup(dividerOverrides);
  const raises =
    params.style === 'standard' && !dim.liteFloorOpen
      ? resolveFloorRaises(params, dim.floorThickness, dim.interiorHeight)
      : new Map<number, number>();
  const rectangular = compartmentsAreRectangular(params);
  const compartments = [...new Set(cells)]
    .sort((a, b) => a - b)
    .map((id) => {
      const corners = rectangular
        ? cavityCorners(params, dim.innerW, dim.innerD, id, overrides)
        : null;
      const span = corners && cavitySpan(corners);
      return {
        id,
        insideMm: {
          width: span?.cavW ?? null,
          depth: span?.cavD ?? null,
          height: insideMm.height === null ? null : insideMm.height - (raises.get(id) ?? 0),
        },
      };
    });
  return { insideMm, compartments };
}
