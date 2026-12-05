import { printableBookArt } from '@/shared/utils/bookArtRepair';
import type { BookArtRegion } from '@/shared/types/bookJacket';
import { rasterBookSvg } from './bookSvgRaster';
import type { BookSvgRasterJob } from './bookSvgOutlines';

export type BookArtworkJob =
  | { readonly kind: 'svg'; readonly raster: BookSvgRasterJob }
  | {
      readonly kind: 'repair';
      readonly regions: BookArtRegion[];
      readonly size: number;
      readonly enabled: boolean;
      readonly fallbackSize?: number;
    };

export function bookArtworkJob(job: BookArtworkJob) {
  if (job.kind === 'svg') return { kind: 'svg' as const, parsed: rasterBookSvg(job.raster) };
  const initial = printableBookArt(job.regions, job.size, false);
  const size = initial.issue ? (job.fallbackSize ?? job.size) : job.size;
  const result = initial.issue ? printableBookArt(job.regions, size, job.enabled) : initial;
  return { kind: 'repair' as const, result, size };
}

export type BookArtworkReply = ReturnType<typeof bookArtworkJob>;
