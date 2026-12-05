import type { BookArtPoint, BookArtRegion } from '@/shared/types/bookJacket';
import { BOOK_ART_REGION_LIMIT, BOOK_ART_VERTEX_LIMIT } from '@/shared/constants/bookArtwork';
import { artBounds, validBookArtTopology } from '@/shared/utils/bookArt';
import { proxyIndices } from '@/shared/utils/outlineSegments';

export type BookSvgError =
  | 'size'
  | 'xml'
  | 'text'
  | 'open'
  | 'unsupported'
  | 'transform'
  | 'topology'
  | 'colors'
  | 'empty';
export type SvgResult =
  | {
      readonly regions: BookArtRegion[];
      readonly sourceVertices: number;
      readonly vertices: number;
    }
  | { readonly error: BookSvgError };

export interface BookSvgRasterJob {
  readonly layers: readonly { regions: BookArtRegion[]; dark: boolean }[];
  readonly sourceVertices: number;
}

export function finishBookSvg(artwork: BookArtRegion[], sourceVertices: number): SvgResult {
  if (!artwork.length) return { error: 'empty' };
  if (artwork.length > BOOK_ART_REGION_LIMIT) return { error: 'size' };

  // Prefer the coarsest valid outline within 0.12% of the artwork span.
  // Extra deviation is reserved for outlines that cannot fit the vertex cap.
  let withinBudget = false;
  for (const error of [0.0012, 0.0009, 0.0006, 0.00035, 0.0002, 0, 0.0018, 0.0024, 0.003]) {
    let vertices = 0;
    const simplify = (ring: BookArtPoint[]) => {
      const indices = error > 0 && ring.length > 3 ? proxyIndices(ring, error, Infinity) : [];
      const result = indices.length >= 3 ? indices.map((index) => ring[index]) : ring;
      vertices += result.length;
      return result;
    };
    const regions = artwork.map(({ outer, holes }) => ({
      outer: simplify(outer),
      holes: holes.map(simplify),
    }));
    if (vertices > BOOK_ART_VERTEX_LIMIT) continue;
    withinBudget = true;
    if (validBookArtTopology(regions)) {
      const bounds = artBounds(regions.flatMap(({ outer }) => outer));
      const scale = Math.max(bounds.xMax - bounds.xMin, bounds.yMax - bounds.yMin);
      const normalize = (ring: BookArtPoint[]) =>
        ring.map(({ x, y }) => ({ x: (x - bounds.xMin) / scale, y: (y - bounds.yMin) / scale }));
      return {
        regions: regions.map(({ outer, holes }) => ({
          outer: normalize(outer),
          holes: holes.map(normalize),
        })),
        sourceVertices,
        vertices,
      };
    }
  }
  return { error: withinBudget ? 'topology' : 'size' };
}
