import { box, draw } from 'brepjs';
import type { Drawing, Shape3D } from 'brepjs';

export type Vec3 = readonly [number, number, number];
export type Point2 = readonly [number, number];

export function boxBetween(lo: Vec3, hi: Vec3): Shape3D {
  return box(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], {
    at: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2],
  });
}

export function polygon(points: readonly Point2[]): Drawing {
  let pen = draw([points[0][0], points[0][1]]);
  for (let i = 1; i < points.length; i++) pen = pen.lineTo([points[i][0], points[i][1]]);
  return pen.close();
}
