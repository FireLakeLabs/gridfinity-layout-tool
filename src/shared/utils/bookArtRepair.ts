import { squaredDistance } from '@/shared/outlineCleanup/closeRegion';
import { paintPolygon } from '@/shared/scanTrace/colorSegment';
import { findToolBlobs } from '@/shared/scanTrace/toolBlobs';
import type { BookArtPoint, BookArtRegion } from '@/shared/types/bookJacket';
import { BOOK_ART_REGION_LIMIT, BOOK_ART_VERTEX_LIMIT } from '@/shared/constants/bookArtwork';
import { bookArtStructure, compareBookArtStructure } from './bookArtStructure';
import type { BookArtFeature } from './bookArtStructure';
import { bookArtNarrowSpans } from './bookArtFeatures';
import { artBounds, bookArtIssue } from './bookArt';
import { widenBookArt } from './bookArtWiden';
import { proxyIndices } from './outlineSegments';

const BOOK_ART_MIN_SIMILARITY = 0.85;

export interface BookArtRepairReport {
  readonly widenedGaps: number;
  readonly thickenedLines: number;
  readonly removed: readonly BookArtFeature[];
  readonly outlinesBefore: number;
  readonly outlinesAfter: number;
}

interface PrintableBookArtwork {
  regions: BookArtRegion[];
  changedPercent: number;
  repairReport: BookArtRepairReport;
  issue?: undefined;
}

type BookArtRepairResult =
  | PrintableBookArtwork
  | {
      issue: 'stroke' | 'topology' | 'fidelity';
      regions?: undefined;
      candidate?: PrintableBookArtwork;
    };

export function printableBookArt(
  regions: BookArtRegion[],
  sizeMm: number,
  repair = true,
  onRejected?: (
    outlines: BookArtRegion[],
    scores: { area: number; gaps: number; lines: number }
  ) => void
): BookArtRepairResult {
  const scale = (ring: BookArtPoint[]) =>
    ring.map(({ x, y }) => ({ x: x * sizeMm, y: y * sizeMm }));
  const scaled = (art: BookArtRegion[]) =>
    art.map(({ outer, holes }) => ({ outer: scale(outer), holes: holes.map(scale) }));
  const issue = bookArtIssue(scaled(regions));
  const outlinesBefore = regions.reduce((count, { holes }) => count + 1 + holes.length, 0);
  if (!issue)
    return {
      regions,
      changedPercent: 0,
      repairReport: {
        widenedGaps: 0,
        thickenedLines: 0,
        removed: [],
        outlinesBefore,
        outlinesAfter: outlinesBefore,
      } satisfies BookArtRepairReport,
    };
  if (!repair || issue !== 'stroke') return { issue };

  const bounds = artBounds(regions.flatMap(({ outer }) => outer));
  const step = Math.max(0.075, sizeMm / 975);
  const margin = Math.ceil(2 / step);
  const width = Math.ceil((bounds.xMax * sizeMm) / step) + 2 * margin + 1;
  const height = Math.ceil((bounds.yMax * sizeMm) / step) + 2 * margin + 1;
  const toPixels = (ring: readonly BookArtPoint[]) =>
    ring.map(({ x, y }) => ({ x: margin + (x * sizeMm) / step, y: margin + (y * sizeMm) / step }));
  const rasterize = (art: BookArtRegion[]) => {
    const mask = new Uint8Array(width * height);
    // Islands inside holes must be painted after their containers.
    const sorted = [...art].sort((a, b) => {
      const area = ({ outer }: BookArtRegion) => {
        const { xMin, xMax, yMin, yMax } = artBounds(outer);
        return (xMax - xMin) * (yMax - yMin);
      };
      return area(b) - area(a);
    });
    for (const { outer, holes } of sorted) {
      paintPolygon(mask, toPixels(outer), width, height, 1);
      for (const hole of holes) paintPolygon(mask, toPixels(hole), width, height, 0);
    }
    return mask;
  };
  const original = rasterize(regions);
  const originalStructure = bookArtStructure(regions, width, height, toPixels, sizeMm);
  const witnesses = [new Set<number>(), new Set<number>()];
  bookArtNarrowSpans(regions, sizeMm, 0.66, (a, b) => {
    const count = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.23));
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count;
      const x = Math.round(margin + (a.x + (b.x - a.x) * t) / step);
      const y = Math.round(margin + (a.y + (b.y - a.y) * t) / step);
      const at = y * width + x;
      const ink = original[at];
      // A sample on a raster boundary is ambiguous at this pitch. Ignore it
      // if it has no support on the opposite pair of neighbors on either axis.
      if (
        (original[at - 1] === ink && original[at + 1] === ink) ||
        (original[at - width] === ink && original[at + width] === ink)
      ) {
        witnesses[ink]?.add(at);
      }
    }
  });
  const similarity = (candidate: Uint8Array) => {
    let shared = 0;
    let total = 0;
    for (let i = 0; i < candidate.length; i++) {
      shared += original[i] & candidate[i];
      total += original[i] | candidate[i];
    }
    return total ? shared / total : 0;
  };
  let originalDistanceToInk: Float64Array | undefined;
  const morph = (mask: Uint8Array, radius: number, grow: boolean) => {
    const distances =
      mask === original && grow
        ? (originalDistanceToInk ??= squaredDistance(mask, width, height, 1))
        : squaredDistance(mask, width, height, grow ? 1 : 0);
    const threshold = (radius / step) ** 2;
    const result = new Uint8Array(mask.length);
    for (let i = 0; i < result.length; i++) {
      result[i] = Number(distances[i] <= threshold === grow);
    }
    return result;
  };
  let bestRejected:
    | {
        outlines: BookArtRegion[];
        scores: { area: number; gaps: number; lines: number };
        score: number;
      }
    | undefined;
  let fallbackWithLoss: PrintableBookArtwork | undefined;
  const summarizeRepair = (
    candidate: BookArtRegion[],
    raster: Uint8Array,
    retained: number,
    removed: readonly BookArtFeature[]
  ): PrintableBookArtwork => {
    const changes = [new Uint8Array(raster.length), new Uint8Array(raster.length)];
    for (let i = 0; i < raster.length; i++) {
      if (raster[i] !== original[i]) changes[raster[i]][i] = 1;
    }
    const zones = changes.map(
      (data) => findToolBlobs({ width, height, data }, Math.ceil(0.025 / step ** 2), 0).length
    );
    return {
      regions: candidate,
      changedPercent: Math.round((1 - retained) * 1000) / 10,
      repairReport: {
        widenedGaps: zones[0],
        thickenedLines: zones[1],
        removed,
        outlinesBefore,
        outlinesAfter: candidate.reduce((count, { holes }) => count + 1 + holes.length, 0),
      } satisfies BookArtRepairReport,
    };
  };
  const checkCandidate = (candidate: BookArtRegion[]) => {
    if (bookArtIssue(scaled(candidate))) return undefined;
    const raster = rasterize(candidate);
    const retained = similarity(raster);
    // A repair must retain 85% filled-area overlap and 80% of sampled narrow
    // centerlines in each color. Structure is independently matched one-to-one.
    const [gaps, lines] = witnesses.map((sites, ink) => {
      let preserved = 0;
      for (const at of sites) preserved += Number(raster[at] === ink);
      return sites.size ? preserved / sites.size : 1;
    });
    const removed =
      retained >= BOOK_ART_MIN_SIMILARITY && gaps >= 0.8 && lines >= 0.8
        ? compareBookArtStructure(
            originalStructure,
            bookArtStructure(candidate, width, height, toPixels, sizeMm),
            step
          )
        : undefined;
    if (!removed) {
      const score = Math.min(gaps, lines) + retained;
      if (!bestRejected || score > bestRejected.score) {
        bestRejected = { outlines: candidate, scores: { area: retained, gaps, lines }, score };
      }
      return undefined;
    }
    const result = summarizeRepair(candidate, raster, retained, removed);
    if (!removed.length) return result;
    // A candidate that drops details is a fallback. Try every remaining
    // repair before offering it and prefer the fewest losses.
    const priorLosses = fallbackWithLoss?.repairReport.removed.length ?? Infinity;
    if (
      removed.length < priorLosses ||
      (removed.length === priorLosses &&
        result.changedPercent < (fallbackWithLoss?.changedPercent ?? Infinity))
    ) {
      fallbackWithLoss = result;
    }
    return undefined;
  };
  for (const outlines of widenBookArt(regions, sizeMm)) {
    const printable = checkCandidate(outlines);
    if (printable) return printable;
  }
  const trace = (mask: Uint8Array) => {
    if (similarity(mask) < BOOK_ART_MIN_SIMILARITY) return undefined;
    const blobs = findToolBlobs({ width, height, data: mask }, 4, 0.00008);
    if (blobs.length > BOOK_ART_REGION_LIMIT) return undefined;
    for (const tolerance of [0.1, 0.16, 0.23, 0.3]) {
      const convert = (ring: readonly BookArtPoint[]) =>
        proxyIndices(ring, tolerance / step, Infinity).map((index) => {
          const { x, y } = ring[index];
          return {
            x: Math.min(bounds.xMax, Math.max(0, ((x - margin) * step) / sizeMm)),
            y: Math.min(bounds.yMax, Math.max(0, ((y - margin) * step) / sizeMm)),
          };
        });
      const candidate = blobs
        .map(({ contour, holes }) => ({
          outer: convert(contour),
          holes: holes.map(convert).filter((ring) => ring.length >= 3),
        }))
        .filter(({ outer }) => outer.length >= 3);
      const vertices = candidate.reduce(
        (n, { outer, holes }) =>
          n + outer.length + holes.reduce((sum, ring) => sum + ring.length, 0),
        0
      );
      if (vertices > BOOK_ART_VERTEX_LIMIT) continue;
      const printable = checkCandidate(candidate);
      if (printable) return printable;
    }
  };
  let local = original;
  let outlines = regions;
  for (const diameter of [0.74, 0.88, 1.04]) {
    const widened = local.slice();
    bookArtNarrowSpans(outlines, sizeMm, 0.78, (from, to, span) => {
      const x = margin + from.x / step;
      const y = margin + from.y / step;
      const dx = (to.x - from.x) / step;
      const dy = (to.y - from.y) / step;
      const middle = Math.round(y + dy / 2) * width + Math.round(x + dx / 2);
      const ink = local[middle];
      const r = Math.max(diameter, span) / step / 2;
      const length = dx * dx + dy * dy;
      for (
        let j = Math.max(0, Math.floor(Math.min(y, y + dy) - r));
        j < Math.min(height, Math.ceil(Math.max(y, y + dy) + r));
        j++
      ) {
        for (
          let i = Math.max(0, Math.floor(Math.min(x, x + dx) - r));
          i < Math.min(width, Math.ceil(Math.max(x, x + dx) + r));
          i++
        ) {
          const t =
            length > 0 ? Math.max(0, Math.min(1, ((i - x) * dx + (j - y) * dy) / length)) : 0;
          if ((i - x - t * dx) ** 2 + (j - y - t * dy) ** 2 <= r * r) widened[j * width + i] = ink;
        }
      }
    });
    const candidate = trace(widened);
    if (candidate) return candidate;
    for (const radius of [0.32, 0.43]) {
      const opened = morph(morph(widened, radius, false), radius, true);
      const closed = morph(morph(widened, radius, true), radius, false);
      const repaired =
        trace(opened) ??
        trace(closed) ??
        trace(morph(morph(opened, radius, true), radius, false)) ??
        trace(morph(morph(closed, radius, false), radius, true));
      if (repaired) return repaired;
    }
    local = widened;
    outlines = findToolBlobs({ width, height, data: local }, 4, 0.00008).map(
      ({ contour, holes }) => {
        const points = (ring: readonly BookArtPoint[]) =>
          proxyIndices(ring, 1.1, Infinity).map((i) => ({
            x: ((ring[i].x - margin) * step) / sizeMm,
            y: ((ring[i].y - margin) * step) / sizeMm,
          }));
        return { outer: points(contour), holes: holes.map(points) };
      }
    );
  }
  for (const radius of [0.36, 0.48, 0.62, 0.75, 0.82, 0.88, 0.94, 1.02, 1.12, 1.25, 1.4, 1.55]) {
    const closed = morph(morph(original, radius, true), radius, false);
    const opened = morph(morph(closed, radius, false), radius, true);
    if (similarity(opened) < 0.6) break;
    const candidate = trace(opened);
    if (candidate) return candidate;
  }
  // A narrow outlined image can lose its outline during opening even though
  // a small outward offset would retain the printable shape.
  for (const radius of [0.36, 0.52, 0.74]) {
    const closed = morph(morph(original, radius, true), radius, false);
    for (const growth of [0, 0.12, 0.2, 0.28]) {
      const candidate = trace(growth ? morph(closed, growth, true) : closed);
      if (candidate) return candidate;
    }
  }
  if (fallbackWithLoss) return fallbackWithLoss;
  if (bestRejected) {
    const { outlines, scores } = bestRejected;
    onRejected?.(outlines, scores);
    const after = bookArtStructure(outlines, width, height, toPixels, sizeMm);
    const removed = compareBookArtStructure(originalStructure, after, step, true) ?? [];
    return {
      issue: 'fidelity',
      candidate: summarizeRepair(outlines, rasterize(outlines), scores.area, removed),
    };
  }
  return { issue: 'fidelity' as const };
}
