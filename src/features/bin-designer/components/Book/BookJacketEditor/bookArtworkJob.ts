import { printableBookArt } from '@/shared/utils/bookArtRepair';
import type { BookArtRegion } from '@/shared/types/bookJacket';
import { BOOK_SVG_MAX_BYTES, decodeBookSvg, parseBookSvg } from './bookSvg';

export type BookArtworkJob =
  | { readonly kind: 'svg'; readonly bytes: Uint8Array }
  | {
      readonly kind: 'repair';
      readonly regions: BookArtRegion[];
      readonly size: number;
      readonly enabled: boolean;
      readonly fallbackSize?: number;
    };

export function bookArtworkJob(job: BookArtworkJob) {
  if (job.kind === 'svg') {
    try {
      const parsed =
        job.bytes.length > BOOK_SVG_MAX_BYTES
          ? { error: 'size' as const }
          : parseBookSvg(decodeBookSvg(job.bytes), true);
      return { kind: 'svg' as const, parsed };
    } catch {
      return { kind: 'svg' as const, parsed: { error: 'xml' as const } };
    }
  }
  const initial = printableBookArt(job.regions, job.size, false);
  const size = initial.issue ? (job.fallbackSize ?? job.size) : job.size;
  const result = initial.issue ? printableBookArt(job.regions, size, job.enabled) : initial;
  return { kind: 'repair' as const, result, size };
}

export type BookArtworkReply = ReturnType<typeof bookArtworkJob>;
