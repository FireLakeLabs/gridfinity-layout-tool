import type { BinParams } from '@/shared/types/bin';
import { buildOverrideLookup, hasDividerLean, isNestingBase } from '@/shared/types/bin';
import { isPartialMask } from '@/shared/utils/cellMask';
import { lipInnerReachMm } from '@/shared/utils/lipNotchPlan';
import { overhangExpansion } from '@/shared/utils/overhang';
import { resolveSlant } from '@/shared/utils/slantPlan';
import { cavityCorners } from '@/features/generation/worker/generators/compartmentCavities';
import { compartmentsAreRectangular } from '@/features/generation/worker/generators/compartmentBuilder';
import { planLabelShelfEnvelopes } from '@/features/generation/worker/generators/labelSocketKeepouts';
import { resolveFloorRaises } from '@/features/generation/worker/generators/floorRaisePlan';
import { deriveDimensions } from '@/features/generation/worker/generators/pipeline/context';
import { taperedInnerBounds } from '@/features/generation/worker/generators/taperedOuter';

type Dimensions = ReturnType<typeof deriveDimensions>;
type Rect = ReturnType<typeof taperedInnerBounds>;

function rectangle(width: number, depth: number, x = 0, y = 0): Rect {
  return { minX: x - width / 2, maxX: x + width / 2, minY: y - depth / 2, maxY: y + depth / 2 };
}

function intersect(a: Rect, b: Rect): Rect {
  return {
    minX: Math.max(a.minX, b.minX),
    maxX: Math.min(a.maxX, b.maxX),
    minY: Math.max(a.minY, b.minY),
    maxY: Math.min(a.maxY, b.maxY),
  };
}

function spans(rect: Rect | null) {
  return (
    rect && {
      width: Math.max(0, rect.maxX - rect.minX),
      depth: Math.max(0, rect.maxY - rect.minY),
    }
  );
}

function planInterior(params: BinParams, dim: Dimensions) {
  const body = rectangle(dim.innerW, dim.innerD);
  const expansion = overhangExpansion(dim.overhang);
  const outerW = dim.outerW + expansion.addW;
  const outerD = dim.outerD + expansion.addD;
  const x = expansion.offsetX - dim.innerOffsetX;
  const y = expansion.offsetY - dim.innerOffsetY;
  const lipReach = dim.hasLip ? lipInnerReachMm(params) : 0;
  const lip = rectangle(outerW - 2 * lipReach, outerD - 2 * lipReach, x, y);
  const top = dim.interiorHeight + dim.collarHeight;
  const wallTop = dim.wallTopZ - dim.baseOffsetZ;
  const supportStart = wallTop - (dim.lipHasSupport ? dim.lipSupportDepth : 0);
  const floorExists = !dim.liteFloorOpen && !isNestingBase(params.base);
  const slant = resolveSlant(params);
  const simple =
    !slant && !dim.isSlotted && !isPartialMask(params.cellMask) && !isNestingBase(params.base);
  const taper = dim.overhang.taper;
  const shelves = simple
    ? planLabelShelfEnvelopes(params, dim.innerW, dim.innerD, dim.interiorHeight)
    : [];
  const features = [
    ...(params.scoop.enabled ? ['scoop'] : []),
    ...(params.slide.enabled || params.lid.enabled ? ['slide or lid hardware'] : []),
    ...(params.handles.enabled ? ['handles'] : []),
    ...(params.inserts.length ? ['floor inserts'] : []),
    ...(params.interiorFilletMm ? ['interior fillets'] : []),
    ...(slant ? ['slanted rim'] : []),
  ];

  function fit(rect: Rect | null, floorZ: number, divided = false) {
    const opening = rect && intersect(rect, lip);
    const taperedFloor =
      taper && taperedInnerBounds(outerW, outerD, wallTop, params.wallThickness, taper, floorZ);
    const floorBounds = taperedFloor && {
      minX: taperedFloor.minX + x,
      maxX: taperedFloor.maxX + x,
      minY: taperedFloor.minY + y,
      maxY: taperedFloor.maxY + y,
    };
    let floor = rect && (floorBounds ? intersect(rect, floorBounds) : rect);
    if (floor && dim.hasLip && floorZ >= supportStart) floor = intersect(floor, lip);
    const drop = opening && floor && intersect(opening, floor);
    const overlaps = rect
      ? shelves.filter(
          ({ x0, x1, y0, y1 }) =>
            x0 < rect.maxX && x1 > rect.minX && y0 < rect.maxY && y1 > rect.minY
        )
      : shelves;

    let clearDepth = spans(drop)?.depth ?? null;
    if (drop && overlaps.length) {
      // Project shelves through the insertion path. Even a narrow shelf can
      // block a rectangular object spanning the reported width.
      let edge = drop.minY;
      clearDepth = 0;
      for (const shelf of [...overlaps].sort((a, b) => a.y0 - b.y0)) {
        if (shelf.y1 <= edge || shelf.y0 >= drop.maxY) continue;
        clearDepth = Math.max(clearDepth, shelf.y0 - edge);
        edge = Math.max(edge, shelf.y1);
      }
      clearDepth = Math.max(clearDepth, drop.maxY - edge);
    }

    const height = floorExists ? Math.max(0, top - floorZ) : null;
    const supportBottom = Math.min(...overlaps.map(({ bottomZ }) => bottomZ));
    return {
      opening: spans(opening),
      floor: floorExists ? spans(floor) : null,
      height,
      belowLip:
        height !== null && lipReach > params.wallThickness
          ? Math.min(height, Math.max(0, supportStart - floorZ))
          : null,
      shelf: overlaps.length
        ? {
            clearDepth,
            heightUnder:
              height === null ? null : Math.max(0, Math.min(height, supportBottom - floorZ)),
            reachesFloor: floorExists && supportBottom <= floorZ,
          }
        : null,
      dropIn:
        drop && floorExists && !divided && !features.length
          ? { width: Math.max(0, drop.maxX - drop.minX), depth: clearDepth }
          : null,
      obstructions: [
        ...(rect ? ['rounded corners'] : ['non-rectangular or height-dependent cavity']),
        ...(divided ? ['dividers'] : []),
        ...(dim.hasLip ? ['stacking lip'] : []),
        ...(taper ? ['wall taper'] : []),
        ...(overlaps.length ? ['label shelf and supports'] : []),
        ...features,
      ],
    };
  }

  return { fit, simple, body };
}

export function binCavityMm(params: BinParams, dim = deriveDimensions(params, true)) {
  if (dim.solid || dim.isTile || dim.isSpacer) return null;
  const { fit, simple, body } = planInterior(params, dim);
  return fit(simple ? body : null, dim.floorThickness, new Set(params.compartments.cells).size > 1);
}

export function binInterior(params: BinParams, dim: Dimensions) {
  if (dim.solid || dim.isTile || dim.isSpacer) return { insideMm: null, compartments: [] };
  const { fit, simple, body } = planInterior(params, dim);
  const { cells, dividerOverrides } = params.compartments;
  const ids = [...new Set(cells)].sort((a, b) => a - b);
  const insideMm = fit(simple ? body : null, dim.floorThickness, ids.length > 1);
  if (!simple) return { insideMm, compartments: [] };

  const overrides = buildOverrideLookup(dividerOverrides);
  const raises =
    params.style === 'standard' && !dim.liteFloorOpen
      ? resolveFloorRaises(params, dim.floorThickness, dim.interiorHeight)
      : new Map<number, number>();
  const rectangular = compartmentsAreRectangular(params) && !hasDividerLean(params.compartments);
  const compartments = ids.map((id) => {
    const corners = rectangular
      ? cavityCorners(params, dim.innerW, dim.innerD, id, overrides)
      : null;
    return {
      id,
      insideMm: fit(
        corners && {
          minX: Math.max(corners.bl[0], corners.tl[0]),
          maxX: Math.min(corners.br[0], corners.tr[0]),
          minY: Math.max(corners.bl[1], corners.br[1]),
          maxY: Math.min(corners.tl[1], corners.tr[1]),
        },
        dim.floorThickness + (raises.get(id) ?? 0)
      ),
    };
  });
  return { insideMm, compartments };
}
