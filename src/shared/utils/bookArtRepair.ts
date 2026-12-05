import { squaredDistance } from '@/shared/outlineCleanup/closeRegion';
import { paintPolygon } from '@/shared/scanTrace/colorSegment';
import { findToolBlobs } from '@/shared/scanTrace/toolBlobs';
import type { BookArtPoint, BookArtRegion } from '@/shared/types/bookJacket';
import { BOOK_ART_REGION_LIMIT, BOOK_ART_VERTEX_LIMIT } from '@/shared/types/bookJacket';
import { artBounds, bookArtIssue } from './bookArt';
import { proxyIndices } from './outlineSegments';

export const BOOK_ART_MIN_SIMILARITY = 0.85;

export function printableBookArt(regions: BookArtRegion[], sizeMm: number, repair = true) {
  const scale = (ring: BookArtPoint[]) =>
    ring.map(({ x, y }) => ({ x: x * sizeMm, y: y * sizeMm }));
  const scaled = (art: BookArtRegion[]) =>
    art.map(({ outer, holes }) => ({ outer: scale(outer), holes: holes.map(scale) }));
  const issue = bookArtIssue(scaled(regions));
  if (!issue) return { regions, changedPercent: 0 };
  if (!repair || issue !== 'stroke') return { issue };

  const bounds = artBounds(regions.flatMap(({ outer }) => outer));
  const step = Math.max(0.075, sizeMm / 975);
  const margin = Math.ceil(2 / step);
  const width = Math.ceil((bounds.xMax * sizeMm) / step) + 2 * margin + 1;
  const height = Math.ceil((bounds.yMax * sizeMm) / step) + 2 * margin + 1;
  const toPixels = (ring: BookArtPoint[]) =>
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
  const similarity = (candidate: Uint8Array) => {
    let shared = 0;
    let total = 0;
    for (let i = 0; i < candidate.length; i++) {
      shared += original[i] & candidate[i];
      total += original[i] | candidate[i];
    }
    return total ? shared / total : 0;
  };
  const morph = (mask: Uint8Array, radius: number, grow: boolean) => {
    const distances = squaredDistance(mask, width, height, grow ? 1 : 0);
    const threshold = (radius / step) ** 2;
    return Uint8Array.from(distances, (value) =>
      Number(grow ? value <= threshold : value > threshold)
    );
  };
  const trace = (mask: Uint8Array) => {
    if (similarity(mask) < BOOK_ART_MIN_SIMILARITY) return undefined;
    const blobs = findToolBlobs({ width, height, data: mask }, 4, 0.00008);
    if (blobs.length > BOOK_ART_REGION_LIMIT) return undefined;
    for (const tolerance of [0.075, 0.1, 0.16, 0.22, 0.3]) {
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
      if (vertices > BOOK_ART_VERTEX_LIMIT || bookArtIssue(scaled(candidate))) continue;
      const retained = similarity(rasterize(candidate));
      if (retained >= BOOK_ART_MIN_SIMILARITY) {
        return { regions: candidate, changedPercent: Math.round((1 - retained) * 1000) / 10 };
      }
    }
  };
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
  return { issue: 'fidelity' as const };
}
