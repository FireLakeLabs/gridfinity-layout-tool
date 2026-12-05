import { BOOK_INLAY_MIN_LINE_MM } from '@/shared/constants/bookFit';
import type { BookArtPoint, BookArtRegion } from '@/shared/types/bookJacket';
import {
  EdgeGrid,
  outlinesComeWithin,
  outlinesWithinGap,
  outlinesTouch,
  touchesItself,
} from './outlineSegments';
import type { BookRect } from './bookPlan';

export function artBounds(points: readonly BookArtPoint[]): BookRect {
  return points.reduce<BookRect>(
    (bounds, { x, y }) => ({
      xMin: Math.min(bounds.xMin, x),
      xMax: Math.max(bounds.xMax, x),
      yMin: Math.min(bounds.yMin, y),
      yMax: Math.max(bounds.yMax, y),
    }),
    { xMin: Infinity, xMax: -Infinity, yMin: Infinity, yMax: -Infinity }
  );
}

export function rectRing({ xMin, yMin, xMax, yMax }: BookRect): BookArtPoint[] {
  return [
    { x: xMin, y: yMin },
    { x: xMax, y: yMin },
    { x: xMax, y: yMax },
    { x: xMin, y: yMax },
  ];
}

export function artArea(ring: readonly BookArtPoint[]): number {
  return (
    ring.reduce((area, a, i) => {
      const b = ring[(i + 1) % ring.length];
      return area + a.x * b.y - b.x * a.y;
    }, 0) / 2
  );
}

export function insideArtRing(point: BookArtPoint, ring: readonly BookArtPoint[]): boolean {
  let inside = false;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    if (
      a.y > point.y !== b.y > point.y &&
      point.x < a.x + ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y)
    ) {
      inside = !inside;
    }
  }
  return inside;
}

function contains(region: BookArtRegion, point: BookArtPoint): boolean {
  return (
    insideArtRing(point, region.outer) && !region.holes.some((hole) => insideArtRing(point, hole))
  );
}

function rings(region: BookArtRegion) {
  return [region.outer, ...region.holes];
}

export function artRegionsConflict(
  a: BookArtRegion,
  b: BookArtRegion,
  gap: number,
  exact = false
): boolean {
  return (
    contains(a, b.outer[0]) ||
    contains(b, a.outer[0]) ||
    rings(a).some((aRing) =>
      rings(b).some((bRing) =>
        gap === 0
          ? outlinesTouch(aRing, bRing)
          : (exact ? outlinesWithinGap : outlinesComeWithin)(aRing, bRing, gap)
      )
    )
  );
}

export function validArtRing(ring: readonly BookArtPoint[]): boolean {
  return (
    ring.length >= 3 &&
    ring.every(
      (point, index) =>
        Math.hypot(
          point.x - ring[(index + 1) % ring.length].x,
          point.y - ring[(index + 1) % ring.length].y
        ) > 1e-7
    ) &&
    Math.abs(artArea(ring)) > 1e-10 &&
    !touchesItself(ring)
  );
}

export function validBookArtTopology(regions: readonly BookArtRegion[]): boolean {
  return regions.every(
    (region, index) =>
      rings(region).every(validArtRing) &&
      region.holes.every(
        (hole, i) =>
          insideArtRing(hole[0], region.outer) &&
          !outlinesTouch(hole, region.outer) &&
          region.holes
            .slice(0, i)
            .every(
              (other) =>
                !insideArtRing(hole[0], other) &&
                !insideArtRing(other[0], hole) &&
                !outlinesTouch(hole, other)
            )
      ) &&
      regions.slice(0, index).every((other) => !artRegionsConflict(region, other, 0))
  );
}

/** Measure opposed edges, ignoring the vanishing width at an ordinary corner. */
function hasThinSpan(ring: readonly BookArtPoint[], minimum: number): boolean {
  const grid = new EdgeGrid(ring, minimum);
  const near: number[] = [];
  return ring.some((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const ux = (b.x - a.x) / length;
    const uy = (b.y - a.y) / length;
    grid.collect(a, b, minimum, near);
    return near.some((j) => {
      const c = ring[j];
      if (j <= i + 1 || (i === 0 && j === ring.length - 1)) return false;
      const d = ring[(j + 1) % ring.length];
      const other = Math.hypot(d.x - c.x, d.y - c.y);
      if ((d.x - c.x) * ux + (d.y - c.y) * uy > -0.85 * other) return false;
      const project = (p: BookArtPoint) => (p.x - a.x) * ux + (p.y - a.y) * uy;
      const p = project(d);
      const q = project(c);
      const lo = Math.max(0, p);
      const hi = Math.min(length, q);
      if (hi - lo < Math.min(minimum / 4, length / 2, other / 2)) return false;
      const t = ((lo + hi) / 2 - p) / (q - p);
      const across = Math.abs(
        (d.x + (c.x - d.x) * t - a.x) * uy - (d.y + (c.y - d.y) * t - a.y) * ux
      );
      return across < minimum - 1e-6;
    });
  });
}

export function bookArtIssue(
  regions: readonly BookArtRegion[],
  minimum = BOOK_INLAY_MIN_LINE_MM
): 'topology' | 'stroke' | undefined {
  if (!regions.length || !validBookArtTopology(regions)) return 'topology';
  for (const [index, region] of regions.entries()) {
    const tooNarrow = rings(region).some((ring) => {
      const { xMin, xMax, yMin, yMax } = artBounds(ring);
      return Math.min(xMax - xMin, yMax - yMin) < minimum - 1e-6 || hasThinSpan(ring, minimum);
    });
    if (
      tooNarrow ||
      region.holes.some(
        (hole, i) =>
          outlinesWithinGap(hole, region.outer, minimum - 1e-5) ||
          region.holes.slice(0, i).some((other) => outlinesWithinGap(hole, other, minimum - 1e-5))
      ) ||
      regions
        .slice(0, index)
        .some((other) => artRegionsConflict(region, other, minimum - 1e-5, true))
    )
      return 'stroke';
  }
  return undefined;
}

const artworkChecks = new WeakMap<
  readonly BookArtRegion[],
  { size: number; issue: ReturnType<typeof bookArtIssue> }
>();

export function placedBookArtworkIssue(regions: readonly BookArtRegion[], size: number) {
  const cached = artworkChecks.get(regions);
  if (cached?.size === size) return cached.issue;
  const scale = (ring: readonly BookArtPoint[]) =>
    ring.map(({ x, y }) => ({ x: x * size, y: y * size }));
  const issue = bookArtIssue(
    regions.map(({ outer, holes }) => ({ outer: scale(outer), holes: holes.map(scale) }))
  );
  artworkChecks.set(regions, { size, issue });
  return issue;
}
