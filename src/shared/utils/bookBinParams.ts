import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams } from '@/shared/types/bin';
import type { BookBin } from '@/shared/types/book';
import type { BookPlan } from './bookPlan';

export const BOOK_U1_BED = { x: 270, y: 270 } as const;

export function matchingBookBin(plan: BookPlan, bin: BookBin): BinParams {
  const { structure, binMagnets } = plan;
  return {
    ...DEFAULT_BIN_PARAMS,
    // Half sockets on a 42 mm bin keep its full-cell magnet pattern. Native
    // 21 mm pitch gives each foot the bore that matches the book's half pocket.
    width: bin.width / plan.step,
    depth: bin.depth / plan.step,
    gridUnitMm: plan.cellMm,
    height: bin.height,
    base: {
      ...DEFAULT_BIN_PARAMS.base,
      style: structure.binMagnets ? 'magnet' : 'standard',
      magnetDiameter: binMagnets.boreDiameterMm,
      magnetDepth: binMagnets.pocketDepthMm,
    },
  };
}

/** Centre of the generated bin in the assembled frame. */
export function bookBinPosition(plan: BookPlan, bin: BookBin): [number, number, number] {
  const pitch = plan.cellMm / plan.step;
  return [
    plan.grid.xMin + (bin.x + bin.width / 2) * pitch,
    plan.grid.yMin + (bin.y + bin.depth / 2) * pitch,
    plan.z.pocketFloor,
  ];
}

export function bookBinSizeKey(bin: BookBin): string {
  return `${bin.width}×${bin.depth}×${bin.height}`;
}
