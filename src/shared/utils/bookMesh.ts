/**
 * A book box travels as one mesh holding every body, each in the frame it is
 * built and printed in (see `bookPlan.ts`), with one face group per body
 * tagged from its index in `listBookBodies`. That is the shape every mesh in the
 * app already has, so a book needs no transport of its own. It is not a scene:
 * the bodies overlap until `bookMoves` puts each group in its place.
 */

import type { BookMove } from './bookMoves';
import { applyBookMove } from './bookMoves';

export interface BookPartMesh {
  readonly vertices: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint32Array;
}

export interface BookFaceGroup {
  /** Offset into the index array. */
  readonly start: number;
  /** How many indices. */
  readonly count: number;
  readonly tag: number;
}

export interface BookJoinedMesh extends BookPartMesh {
  readonly faceGroups: BookFaceGroup[];
}

/**
 * Added to a body's index to make its face group tag. A bin's tags are feature
 * ids below 256, so a mesh left over from a bin can never read as a book.
 */
export const BOOK_FACE_TAG_BASE = 1000;

export function joinBookParts(parts: readonly BookPartMesh[]): BookJoinedMesh {
  const vertexFloats = parts.reduce((sum, part) => sum + part.vertices.length, 0);
  const indexCount = parts.reduce((sum, part) => sum + part.indices.length, 0);
  const vertices = new Float32Array(vertexFloats);
  const normals = new Float32Array(vertexFloats);
  const indices = new Uint32Array(indexCount);
  const faceGroups: BookFaceGroup[] = [];
  let floatAt = 0;
  let indexAt = 0;
  parts.forEach((part, body) => {
    vertices.set(part.vertices, floatAt);
    normals.set(part.normals, floatAt);
    const base = floatAt / 3;
    for (let i = 0; i < part.indices.length; i++) indices[indexAt + i] = part.indices[i] + base;
    faceGroups.push({
      start: indexAt,
      count: part.indices.length,
      tag: BOOK_FACE_TAG_BASE + body,
    });
    floatAt += part.vertices.length;
    indexAt += part.indices.length;
  });
  return { vertices, normals, indices, faceGroups };
}

interface JoinedArrays {
  readonly vertices: Float32Array | null;
  readonly normals: Float32Array | null;
  readonly indices: Uint32Array | null;
  readonly faceGroups?: readonly BookFaceGroup[];
}

/**
 * The bodies of a joined mesh, in body order, or null when the mesh does not
 * hold exactly `bodyCount` of them: a mesh left over from another design must
 * never be drawn as this book.
 */
export function splitBookMesh(mesh: JoinedArrays, bodyCount: number): BookPartMesh[] | null {
  const { vertices, normals, indices, faceGroups } = mesh;
  if (!vertices || !normals || !indices || faceGroups?.length !== bodyCount) return null;
  const parts: BookPartMesh[] = [];
  for (let body = 0; body < bodyCount; body++) {
    const group = faceGroups.find((g) => g.tag === BOOK_FACE_TAG_BASE + body);
    if (!group || group.count === 0) return null;
    const range = indices.subarray(group.start, group.start + group.count);
    let lo = range[0];
    let hi = range[0];
    for (const index of range) {
      if (index < lo) lo = index;
      if (index > hi) hi = index;
    }
    const own = new Uint32Array(range.length);
    for (let i = 0; i < range.length; i++) own[i] = range[i] - lo;
    parts.push({
      vertices: vertices.subarray(lo * 3, (hi + 1) * 3),
      normals: normals.subarray(lo * 3, (hi + 1) * 3),
      indices: own,
    });
  }
  return parts;
}

export interface BookTriangleSoup {
  /** Nine floats a triangle. */
  readonly vertices: Float32Array;
  /** The face normal, repeated on each corner. */
  readonly normals: Float32Array;
}

/** Whether a writer that welds vertices at six decimals would make these one vertex. */
function welds(p: readonly number[], q: readonly number[]): boolean {
  return p.every((value, axis) => value.toFixed(6) === q[axis].toFixed(6));
}

/**
 * A body as loose triangles for a 3MF, moved if asked, without the slivers
 * welding would collapse.
 */
export function bookTriangleSoup(
  vertices: ArrayLike<number>,
  indices: ArrayLike<number>,
  move?: BookMove
): BookTriangleSoup {
  const out: number[] = [];
  const normals: number[] = [];
  const corner = (index: number): number[] => {
    const p = [vertices[index * 3], vertices[index * 3 + 1], vertices[index * 3 + 2]] as const;
    const placed = move ? applyBookMove(move, p) : p;
    return [Math.fround(placed[0]), Math.fround(placed[1]), Math.fround(placed[2])];
  };
  for (let t = 0; t < indices.length; t += 3) {
    const a = corner(indices[t]);
    const b = corner(indices[t + 1]);
    const c = corner(indices[t + 2]);
    // Only a triangle with two corners on one welded vertex goes. One with
    // three distinct corners in a line fills a T-junction, and dropping it
    // would open the surface.
    if (welds(a, b) || welds(b, c) || welds(a, c)) continue;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const length = Math.hypot(n[0], n[1], n[2]) || 1;
    for (const p of [a, b, c]) {
      out.push(p[0], p[1], p[2]);
      normals.push(n[0] / length, n[1] / length, n[2] / length);
    }
  }
  return { vertices: new Float32Array(out), normals: new Float32Array(normals) };
}
