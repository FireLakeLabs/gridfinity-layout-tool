import { paintPolygon } from '@/shared/scanTrace/colorSegment';
import type { BookArtPoint, BookArtRegion } from '@/shared/types/bookJacket';
import { artBounds } from './bookArt';

export interface BookArtFeature {
  readonly kind: 'shape' | 'hole';
  readonly shape: number;
  readonly hole?: number;
  readonly xMm: number;
  readonly yMm: number;
}

interface LabeledFeature extends BookArtFeature {
  readonly id: number;
}

export function bookArtStructure(
  regions: readonly BookArtRegion[],
  width: number,
  height: number,
  pixels: (ring: readonly BookArtPoint[]) => BookArtPoint[],
  sizeMm: number
) {
  const labels = new Uint16Array(width * height);
  const features: LabeledFeature[] = [];
  const paint = (ring: BookArtPoint[], shape: number, hole?: number) => {
    const b = artBounds(ring);
    const id = features.length + 1;
    features.push({
      id,
      kind: hole === undefined ? 'shape' : 'hole',
      shape,
      hole,
      xMm: Math.round((b.xMin + b.xMax) * sizeMm * 5) / 10,
      yMm: Math.round((b.yMin + b.yMax) * sizeMm * 5) / 10,
    });
    paintPolygon(labels, pixels(ring), width, height, id);
  };
  const area = ({ outer }: BookArtRegion) => {
    const b = artBounds(outer);
    return (b.xMax - b.xMin) * (b.yMax - b.yMin);
  };
  for (const { region, index } of regions
    .map((region, index) => ({ region, index }))
    .sort((a, b) => area(b.region) - area(a.region))) {
    paint(region.outer, index + 1);
    region.holes.forEach((hole, i) => paint(hole, index + 1, i + 1));
  }
  return { labels, features };
}

export function compareBookArtStructure(
  before: ReturnType<typeof bookArtStructure>,
  after: ReturnType<typeof bookArtStructure>,
  pixelMm: number,
  describeLoss = false
) {
  const counts = before.features.map(() => new Map<number, number>());
  for (let i = 0; i < before.labels.length; i++) {
    const source = before.labels[i];
    if (!source) continue;
    const hits = counts[source - 1];
    const target = after.labels[i];
    hits.set(target, (hits.get(target) ?? 0) + 1);
  }
  const removed: BookArtFeature[] = [];
  const matches = new Map<number, number>();
  for (const { id, ...feature } of before.features) {
    const hits = [...counts[id - 1]].sort((a, b) => b[1] - a[1]);
    const sameKind = hits.filter(([target]) => after.features[target - 1]?.kind === feature.kind);
    const total = hits.reduce((sum, [, count]) => sum + count, 0);
    const best = sameKind.at(0);
    if (feature.kind === 'hole' && (counts[id - 1].get(0) ?? 0) > total * 0.2) {
      if (!describeLoss) return undefined;
      removed.push(feature);
      continue;
    }
    if (!best || best[1] < total * 0.5) {
      // Only tiny details can disappear. A hole spilling into the exterior,
      // or a rim splitting into several pieces, is structural damage.
      if (!describeLoss && total * pixelMm ** 2 > 1.8) return undefined;
      removed.push(feature);
      continue;
    }
    if (
      sameKind.slice(1).some(([, count]) => count > total * 0.12) ||
      [...matches.values()].includes(best[0])
    ) {
      if (!describeLoss) return undefined;
      removed.push(feature);
      continue;
    }
    matches.set(id, best[0]);
  }
  if (describeLoss) return removed;
  if (matches.size !== after.features.length) return undefined;
  const parents = new Map(
    before.features.filter((f) => f.kind === 'shape').map((f) => [f.shape, f.id])
  );
  for (const feature of before.features) {
    if (feature.kind !== 'hole') continue;
    const target = matches.get(feature.id);
    if (!target) continue;
    const parent = parents.get(feature.shape);
    const parentMatch = parent === undefined ? undefined : matches.get(parent);
    if (
      parentMatch === undefined ||
      after.features[parentMatch - 1].shape !== after.features[target - 1].shape
    )
      return undefined;
  }
  return removed;
}
