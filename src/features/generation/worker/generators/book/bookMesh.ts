import { getBounds, mesh } from 'brepjs';
import type { ThreeMFPart, ThreeMFPiece } from '../../../export/threemfMultiPart';
import { EXPORT_ANGULAR_TOLERANCE_RAD, EXPORT_TOLERANCE } from '../utils/tolerances';
import type { BookBody, BookPiece } from './bookTypes';

/** Whether the 3MF writer, which welds vertices at six decimals, would make these one vertex. */
function welds(p: readonly number[], q: readonly number[]): boolean {
  return p.every((value, axis) => value.toFixed(6) === q[axis].toFixed(6));
}

/** Triangle soup at the export tolerances, without the slivers welding would collapse. */
export function meshBookBody(body: BookBody): ThreeMFPart {
  const tessellated = mesh(body.solid, {
    tolerance: EXPORT_TOLERANCE,
    angularTolerance: EXPORT_ANGULAR_TOLERANCE_RAD,
  });
  const points = tessellated.vertices;
  const { triangles } = tessellated;
  const vertices: number[] = [];
  const normals: number[] = [];
  for (let t = 0; t < triangles.length; t += 3) {
    const corners = [triangles[t], triangles[t + 1], triangles[t + 2]].map((i) => [
      Math.fround(points[i * 3]),
      Math.fround(points[i * 3 + 1]),
      Math.fround(points[i * 3 + 2]),
    ]);
    const [a, b, c] = corners;
    // Only a triangle with two corners on one welded vertex goes. One with
    // three distinct corners in a line fills a T-junction, and dropping it
    // would open the surface.
    if (welds(a, b) || welds(b, c) || welds(a, c)) continue;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const length = Math.hypot(n[0], n[1], n[2]) || 1;
    for (const corner of corners) {
      vertices.push(corner[0], corner[1], corner[2]);
      normals.push(n[0] / length, n[1] / length, n[2] / length);
    }
  }
  return {
    name: body.name,
    extruder: body.toolhead,
    vertices: new Float32Array(vertices),
    normals: new Float32Array(normals),
  };
}

export function meshBookPieces(pieces: readonly BookPiece[]): ThreeMFPiece[] {
  return pieces.map((piece) => ({ name: piece.name, parts: piece.bodies.map(meshBookBody) }));
}

export function disposeBookPieces(pieces: readonly BookPiece[]): void {
  for (const piece of pieces) for (const body of piece.bodies) body.solid.delete();
}

export interface BookExtent {
  readonly xMin: number;
  readonly xMax: number;
  readonly yMin: number;
  readonly yMax: number;
}

export function bookPieceExtent(piece: BookPiece): BookExtent {
  const all = piece.bodies.map((body) => getBounds(body.solid));
  return {
    xMin: Math.min(...all.map((b) => b.xMin)),
    xMax: Math.max(...all.map((b) => b.xMax)),
    yMin: Math.min(...all.map((b) => b.yMin)),
    yMax: Math.max(...all.map((b) => b.yMax)),
  };
}
