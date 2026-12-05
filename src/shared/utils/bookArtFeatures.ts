import type { BookArtPoint, BookArtRegion } from '@/shared/types/bookJacket';
import { artBounds } from './bookArt';
import { boxGap } from './outlineSegments';

interface Edge {
  readonly a: BookArtPoint;
  readonly b: BookArtPoint;
  readonly ring: number;
  readonly side: number;
  readonly count: number;
  readonly length: number;
}

export function bookArtNarrowSpans(
  regions: readonly BookArtRegion[],
  size: number,
  minimum: number,
  visit: (from: BookArtPoint, to: BookArtPoint, width: number) => void
) {
  const rings = regions.flatMap(({ outer, holes }) => [outer, ...holes]);
  const edges: Edge[] = rings.flatMap((points, ring) =>
    points.map(({ x, y }, side) => {
      const a = { x: x * size, y: y * size };
      const next = points[(side + 1) % points.length];
      const b = { x: next.x * size, y: next.y * size };
      return { a, b, ring, side, count: points.length, length: Math.hypot(b.x - a.x, b.y - a.y) };
    })
  );
  const near = (p: BookArtPoint, u: BookArtPoint, v: BookArtPoint) => {
    const dx = v.x - u.x;
    const dy = v.y - u.y;
    const t = Math.max(0, Math.min(1, ((p.x - u.x) * dx + (p.y - u.y) * dy) / (dx * dx + dy * dy)));
    return { x: u.x + t * dx, y: u.y + t * dy };
  };
  for (const [i, { a, b, ring, side, count, length }] of edges.entries()) {
    const ux = (b.x - a.x) / length;
    const uy = (b.y - a.y) / length;
    for (let j = i + 1; j < edges.length; j++) {
      const other = edges[j];
      if (other.ring === ring && (other.side === side + 1 || other.side - side === count - 1))
        continue;
      const { a: c, b: d } = other;
      if (boxGap(a, b, c, d) > minimum) continue;
      if (other.ring !== ring) {
        let width = minimum;
        let center: BookArtPoint | undefined;
        for (const [p, q] of [
          [a, near(a, c, d)],
          [b, near(b, c, d)],
          [c, near(c, a, b)],
          [d, near(d, a, b)],
        ]) {
          const distance = Math.hypot(p.x - q.x, p.y - q.y);
          if (distance < width && distance > 1e-6) {
            width = distance;
            center = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
          }
        }
        if (center) visit(center, center, width);
      }
      const alignment = ((d.x - c.x) * ux + (d.y - c.y) * uy) / other.length;
      if (other.ring === ring ? alignment > -0.72 : Math.abs(alignment) < 0.72) continue;
      const p = (c.x - a.x) * ux + (c.y - a.y) * uy;
      const q = (d.x - a.x) * ux + (d.y - a.y) * uy;
      const lo = Math.max(0, Math.min(p, q));
      const hi = Math.min(length, Math.max(p, q));
      if (hi - lo < Math.min(minimum / 5, length / 2, other.length / 2)) continue;
      const midpoint = (at: number) => {
        const t = (at - p) / (q - p);
        const x = a.x + ux * at;
        const y = a.y + uy * at;
        const cx = c.x + (d.x - c.x) * t;
        const cy = c.y + (d.y - c.y) * t;
        return { x: (x + cx) / 2, y: (y + cy) / 2, width: Math.hypot(x - cx, y - cy) };
      };
      const left = midpoint(lo);
      const right = midpoint(hi);
      const width = (left.width + right.width) / 2;
      if (width > 1e-6 && width < minimum) visit(left, right, width);
    }
  }
  for (const ring of rings) {
    const { xMin, xMax, yMin, yMax } = artBounds(ring);
    const width = Math.min(xMax - xMin, yMax - yMin) * size;
    if (width >= minimum) continue;
    const center = { x: ((xMin + xMax) * size) / 2, y: ((yMin + yMax) * size) / 2 };
    visit(center, center, width);
  }
}
