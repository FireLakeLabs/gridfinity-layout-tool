import type { BookArtPoint, BookArtRegion } from '@/shared/types/bookJacket';
import { BOOK_ART_VERTEX_LIMIT } from '@/shared/constants/bookArtwork';
import { artBounds } from './bookArt';
import { EdgeGrid, proxyIndices } from './outlineSegments';

const interpolate = (a: BookArtPoint, b: BookArtPoint, t: number) => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

function projection(p: BookArtPoint, a: BookArtPoint, b: BookArtPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy);
}

const clampUnit = (t: number) => Math.max(0, Math.min(1, t));

/** Move opposed boundaries apart without deleting either side of a narrow feature. */
export function* widenBookArt(outlines: BookArtRegion[], size: number): Generator<BookArtRegion[]> {
  const initial = outlines.flatMap(({ outer, holes }) => [outer, ...holes]);
  const rings = initial.map((ring) =>
    ring.flatMap((point, index) => {
      const next = ring[(index + 1) % ring.length];
      const steps = Math.max(
        1,
        Math.ceil((size * Math.hypot(next.x - point.x, next.y - point.y)) / 1.5)
      );
      return Array.from({ length: steps }, (_, i) => {
        const { x, y } = interpolate(point, next, i / steps);
        return { x: x * size, y: y * size };
      });
    })
  );
  const source = rings.map((ring) => ring.map((point) => ({ ...point })));
  const bounds = rings.map(artBounds);
  // Leave room for simplification and the small pull back toward the source.
  const clearance = 0.8;
  for (let iteration = 1; iteration <= 20; iteration++) {
    const grids = rings.map((ring) => new EdgeGrid(ring, clearance));
    const moves = rings.map((ring) => ring.map(() => ({ dx: 0, dy: 0, weight: 0 })));
    const accumulate = (ring: number, edge: number, t: number, dx: number, dy: number) => {
      const add = (vertex: number, weight: number) => {
        const move = moves[ring][vertex];
        move.dx += dx * weight;
        move.dy += dy * weight;
        move.weight += weight;
      };
      add(edge, 1 - t);
      add((edge + 1) % rings[ring].length, t);
    };
    for (const [r, first] of rings.entries()) {
      for (let s = r; s < rings.length; s++) {
        const ab = bounds[r];
        const cd = bounds[s];
        if (
          Math.max(ab.xMin - cd.xMax, cd.xMin - ab.xMax, ab.yMin - cd.yMax, cd.yMin - ab.yMax) > 1.8
        )
          continue;
        const second = rings[s];
        const nearby: number[] = [];
        for (const [i, a] of first.entries()) {
          const b = first[(i + 1) % first.length];
          grids[s].collect(a, b, clearance, nearby);
          for (const j of nearby) {
            if (r === s && (j <= i + 1 || (i === 0 && j === first.length - 1))) continue;
            const c = second[j];
            const d = second[(j + 1) % second.length];
            const separate = (t: number, u: number) => {
              const p = interpolate(a, b, t);
              const q = interpolate(c, d, u);
              const distance = Math.hypot(p.x - q.x, p.y - q.y);
              if (distance < 1e-7 || distance >= clearance) return;
              const scale = (0.6 * (clearance - distance)) / distance;
              accumulate(r, i, t, (p.x - q.x) * scale, (p.y - q.y) * scale);
              accumulate(s, j, u, (q.x - p.x) * scale, (q.y - p.y) * scale);
            };
            if (r !== s) {
              separate(0, clampUnit(projection(a, c, d)));
              separate(1, clampUnit(projection(b, c, d)));
              separate(clampUnit(projection(c, a, b)), 0);
              separate(clampUnit(projection(d, a, b)), 1);
              continue;
            }
            const u = { x: b.x - a.x, y: b.y - a.y };
            const v = { x: d.x - c.x, y: d.y - c.y };
            const length = Math.hypot(u.x, u.y);
            const other = Math.hypot(v.x, v.y);
            if (u.x * v.x + u.y * v.y > -0.75 * length * other) continue;
            const lo = Math.max(0, projection(d, a, b));
            const hi = Math.min(1, projection(c, a, b));
            if ((hi - lo) * length < Math.min(0.13, length / 2, other / 2)) continue;
            const middle = (lo + hi) / 2;
            separate(middle, clampUnit(projection(interpolate(a, b, middle), c, d)));
          }
        }
      }
    }
    for (const [r, ring] of rings.entries()) {
      for (const [i, point] of ring.entries()) {
        const { dx, dy, weight } = moves[r][i];
        const from = source[r][i];
        point.x += dx / Math.max(1, weight) + (from.x - point.x) * 0.023;
        point.y += dy / Math.max(1, weight) + (from.y - point.y) * 0.023;
      }
    }
    if (iteration !== 4 && iteration !== 10 && iteration !== 20) continue;
    for (const deviation of [0.16, 0.1, 0.07]) {
      let index = 0;
      let vertices = 0;
      const convert = () => {
        const ring = rings[index++];
        const points = proxyIndices(ring, deviation, Infinity).map((i) => ({
          x: clampUnit(ring[i].x / size),
          y: clampUnit(ring[i].y / size),
        }));
        vertices += points.length;
        return points;
      };
      const candidate = outlines.map(({ holes }) => ({
        outer: convert(),
        holes: holes.map(convert),
      }));
      if (vertices <= BOOK_ART_VERTEX_LIMIT) yield candidate;
    }
  }
}
