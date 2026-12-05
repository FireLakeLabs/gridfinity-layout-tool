import type { BinParams } from '@/shared/types/bin';
import { resolveTextStyle } from '@/shared/types/bin';
import {
  LABEL_PLATE_HEIGHT_MM,
  LABEL_SOCKET_WALL_MM,
  defaultLabelShelfTopMm,
  effectiveLabelSocketClearance,
  labelPlateWidthMm,
  labelLipReservationMm,
} from '@/shared/constants/labelPlates';
import { isPartialMask } from '@/shared/utils/cellMask';
import { labelShelfCollarMm, planLabelTabLayout } from '@/shared/utils/labelTabPlan';
import type { PlannedTabRow, TabSlot } from '@/shared/utils/labelTabPlan';
import { labelShelfKeepoutMm } from '@/shared/utils/lidInteriorRelief';
import { quantize, stableSerialize } from './cacheKeyUtils';
import { gussetDepthAtHeight, planLabelPlateSeats, shelfFilletRadius } from './labelTabBuilder';
import { filletProfileLeg } from './filletProfile';
import { COPLANAR_OVERLAP } from './generatorConstants';

/** An axis-aligned box in the bin-interior frame, open upward from `z0`. */
export interface LabelSocketKeepout {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
  readonly z0: number;
}

/**
 * The air a label plate passes through, from the pocket floor up: a click-in
 * plate drops in from above, and a slide-in plate travels out through the
 * mouth until it clears the shelf edge by its own depth. The interior fillet
 * is fused after the tabs are cut and must leave these empty.
 */
export function planLabelSocketKeepouts(
  params: BinParams,
  innerW: number,
  innerD: number,
  wallHeight: number,
  wallThickness: number
): LabelSocketKeepout[] {
  const seats = planLabelPlateSeats(params, innerW, innerD, wallHeight, wallThickness);
  if (seats.length === 0) return [];
  const clearanceMm = effectiveLabelSocketClearance(
    params.nozzleSizeMm,
    params.label.plateFitOffset
  );
  const pocketD = LABEL_PLATE_HEIGHT_MM + clearanceMm;
  const slide = params.label.socketStyle === 'slideChannel';

  return seats.map((seat) => {
    const halfW = (labelPlateWidthMm(seat.plateWidthU) + clearanceMm) / 2;
    const anchorEdge = seat.y - (seat.slideY * pocketD) / 2;
    const openEdge = slide
      ? anchorEdge + seat.slideY * (params.label.depth - LABEL_SOCKET_WALL_MM + pocketD)
      : seat.y + (seat.slideY * pocketD) / 2;
    return {
      x0: seat.x - halfW,
      x1: seat.x + halfW,
      y0: Math.min(anchorEdge, openEdge),
      y1: Math.max(anchorEdge, openEdge),
      z0: seat.z,
    };
  });
}

type LabelTabLayout = NonNullable<ReturnType<typeof planLabelTabLayout>>;

function shelfBounds(
  { dims, anchor }: LabelTabLayout['plannedRows'][number],
  slot: LabelTabLayout['plannedRows'][number]['slots'][number],
  depth = dims.tabDepth
) {
  const otherY = slot.positionY + (anchor === 'back' ? -depth : depth);
  return {
    x0: slot.tabXStart,
    x1: slot.tabXStart + slot.tabWidth,
    y0: Math.min(slot.positionY, otherY),
    y1: Math.max(slot.positionY, otherY),
  };
}

/** Depth occupied by the shelf and its supports at a bin-interior Z plane. */
function labelShelfDepthAtZ(row: PlannedTabRow, slot: TabSlot, z: number): number {
  const { params, dims } = row;
  const { tabDepth, tabHeight, shelfTopZ, shelfT, socket } = dims;
  const underside = shelfTopZ - shelfT;
  if (z < underside) {
    const gussetLeg = tabHeight - shelfT;
    if (gussetLeg <= 0) return 0;
    // The concave fillet lies inside the triangle between its endpoints.
    const leg =
      params.label.support === 'fillet'
        ? filletProfileLeg(shelfFilletRadius(tabDepth, gussetLeg), gussetLeg)
        : gussetLeg;
    return gussetDepthAtHeight(tabDepth, leg, z - underside + leg);
  }
  const text = resolveTextStyle(params.textDefaults, params.label.textStyle);
  const embossHeight = !socket && slot.text.trim() && text.mode === 'emboss' ? text.depth : 0;
  const above = Math.max(COPLANAR_OVERLAP, labelLipReservationMm(params.label), embossHeight);
  return z <= shelfTopZ + above ? tabDepth : 0;
}

/** Includes the full support so a block using the shelf footprint clears every gusset. */
export function planLabelShelfEnvelopes(
  params: BinParams,
  innerW: number,
  innerD: number,
  interiorHeight: number
) {
  if (!params.label.enabled || isPartialMask(params.cellMask)) return [];
  const layout = planLabelTabLayout(params, innerW, innerD, interiorHeight, params.wallThickness);
  if (!layout) return [];
  const { shelfTopZ, tabHeight } = layout.dims;
  return layout.plannedRows.flatMap((row) =>
    row.slots.map((slot) => ({
      ...shelfBounds(row, slot),
      bottomZ: shelfTopZ - tabHeight,
      atZ(z: number) {
        const depth = labelShelfDepthAtZ(row, slot, z);
        return depth > 0 ? shelfBounds(row, slot, depth) : null;
      },
    }))
  );
}

/**
 * The air above a tab held below the interior ceiling. The fillet climbs to that
 * ceiling, so a corner rounded under the tab would stand proud of it by the
 * little the tab was held back. A tab the user lowered further is left out: well
 * below the ceiling, the rounded corner rising from it is just the corner.
 *
 * Reaches past any side the tab shares with a wall or divider, because the
 * fillet's bonding overlap runs inside them and a cut ending on their face would
 * leave a coplanar sliver for the fuse.
 */
export function planLabelShelfKeepouts(
  params: BinParams,
  innerW: number,
  innerD: number,
  interiorHeight: number,
  wallThickness: number
): LabelSocketKeepout[] {
  if (!params.label.enabled || isPartialMask(params.cellMask)) return [];
  const layout = planLabelTabLayout(params, innerW, innerD, interiorHeight, wallThickness);
  if (!layout) return [];
  const { shelfTopZ } = layout.dims;
  const ceilingMm = interiorHeight + labelShelfCollarMm(params);
  const highest = defaultLabelShelfTopMm(
    ceilingMm,
    params.base.stackingLip,
    params.label,
    labelShelfKeepoutMm(params)
  );
  if (highest >= ceilingMm || shelfTopZ < highest) return [];

  const reach = 0.75 * Math.min(wallThickness, params.compartments.thickness);
  return layout.plannedRows.flatMap((planned) => {
    const towardBack = planned.anchor === 'back';
    return planned.slots.map((slot) => {
      const shelf = shelfBounds(planned, slot);
      return {
        x0: shelf.x0 - (slot.touchesLeft ? reach : 0),
        x1: shelf.x1 + (slot.touchesRight ? reach : 0),
        y0: shelf.y0 - (towardBack ? 0 : reach),
        y1: shelf.y1 + (towardBack ? reach : 0),
        z0: shelfTopZ,
      };
    });
  });
}

export function planLabelTabKeepouts(
  params: BinParams,
  innerW: number,
  innerD: number,
  interiorHeight: number
): LabelSocketKeepout[] {
  const { wallThickness } = params;
  return [
    ...planLabelSocketKeepouts(params, innerW, innerD, interiorHeight, wallThickness),
    ...planLabelShelfKeepouts(params, innerW, innerD, interiorHeight, wallThickness),
  ];
}

export function labelTabKeepoutsKey(keepouts: readonly LabelSocketKeepout[]): string {
  return stableSerialize(
    keepouts.map((k) => [
      quantize(k.x0),
      quantize(k.x1),
      quantize(k.y0),
      quantize(k.y1),
      quantize(k.z0),
    ])
  );
}
