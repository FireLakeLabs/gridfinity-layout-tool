import { paintPolygon } from '@/shared/scanTrace/colorSegment';
import { findToolBlobs } from '@/shared/scanTrace/toolBlobs';
import type { BookArtPoint } from '@/shared/types/bookJacket';
import { finishBookSvg } from './bookSvgOutlines';
import type { BookSvgRasterJob, SvgResult } from './bookSvgOutlines';

export function rasterBookSvg({ layers, sourceVertices }: BookSvgRasterJob): SvgResult {
  const pitch = 1100;
  const side = pitch + 16;
  const ink = new Uint8Array(side * side);
  const toPixels = (ring: BookArtPoint[]) =>
    ring.map(({ x, y }) => ({ x: x * pitch + 8, y: y * pitch + 8 }));
  for (const { regions, dark } of layers) {
    const layer = new Uint8Array(ink.length);
    for (const { outer, holes } of regions) {
      paintPolygon(layer, toPixels(outer), side, side, 1);
      for (const hole of holes) paintPolygon(layer, toPixels(hole), side, side, 0);
    }
    for (let i = 0; i < ink.length; i++) {
      if (layer[i]) ink[i] = dark ? 1 : 0;
    }
  }
  const toPoints = (ring: readonly BookArtPoint[]) =>
    ring.map(({ x, y }) => ({ x: (x - 8) / pitch, y: (y - 8) / pitch }));
  const artwork = findToolBlobs({ width: side, height: side, data: ink }, 4, 0.00008).map(
    ({ contour, holes }) => ({
      outer: toPoints(contour),
      holes: holes.map(toPoints),
    })
  );
  return finishBookSvg(artwork, sourceVertices);
}
