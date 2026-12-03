/**
 * Measurements on kernel solids and on the surfaces exported from them, for
 * tests of parts that have to fit each other. Everything here is a boolean, an
 * exact volume or an edge count, never a ray probe: a ray along a tangent or
 * coincident face miscounts, and joints are made of them.
 */

import { intersect, measureVolume, mesh, unwrap } from 'brepjs';
import type { Shape3D, ValidSolid } from 'brepjs';
import { EXPORT_ANGULAR_TOLERANCE_RAD, EXPORT_TOLERANCE } from '../utils/tolerances';

export function volumeMm3(solid: Shape3D): number {
  return unwrap(measureVolume(solid));
}

/** Volume two solids share. Zero means they do not overlap. */
export function sharedVolumeMm3(a: Shape3D, b: Shape3D): number {
  const result = intersect(a as ValidSolid, b as ValidSolid);
  // The kernel may answer an empty intersection with an error instead of an empty shape.
  if (!result.ok) return 0;
  try {
    const volume = measureVolume(result.value);
    return volume.ok ? Math.abs(volume.value) : 0;
  } finally {
    result.value.delete();
  }
}

export interface SurfaceStats {
  readonly triangles: number;
  /** Edges with one triangle. Zero on a closed surface. */
  readonly boundaryEdges: number;
  /** Edges with more than two triangles. */
  readonly nonManifoldEdges: number;
  /**
   * Edges whose two triangles run along them the same way, so one of the two
   * faces the wrong side. A slicer reads these as holes even on a closed surface.
   */
  readonly misorientedEdges: number;
  /** Positive when the surface as a whole winds outward. */
  readonly signedVolumeMm3: number;
  readonly hasNonFinite: boolean;
}

/**
 * What a slicer would object to in a triangle surface. Vertices are welded by
 * position first, because the kernel meshes each face on its own and a closed
 * solid still arrives with separate vertices along every shared edge.
 *
 * `triangles` indexes `vertices`; leave it out for a triangle soup.
 */
export function surfaceStats(
  vertices: ArrayLike<number>,
  triangles?: ArrayLike<number>
): SurfaceStats {
  const count = triangles ? triangles.length / 3 : vertices.length / 9;
  const corner = (t: number, k: number): number => (triangles ? triangles[t * 3 + k] : t * 3 + k);
  const QUANTIZE = 1e4;
  const key = (i: number): string =>
    `${Math.round(vertices[i * 3] * QUANTIZE)},${Math.round(vertices[i * 3 + 1] * QUANTIZE)},${Math.round(vertices[i * 3 + 2] * QUANTIZE)}`;
  // Per undirected edge: how many triangles run it low-key-to-high, and how many the other way.
  const edges = new Map<string, [number, number]>();
  let sixVolumes = 0;
  let hasNonFinite = false;
  for (let t = 0; t < count; t++) {
    const [a, b, c] = [corner(t, 0), corner(t, 1), corner(t, 2)];
    const [ax, ay, az] = [vertices[a * 3], vertices[a * 3 + 1], vertices[a * 3 + 2]];
    const [bx, by, bz] = [vertices[b * 3], vertices[b * 3 + 1], vertices[b * 3 + 2]];
    const [cx, cy, cz] = [vertices[c * 3], vertices[c * 3 + 1], vertices[c * 3 + 2]];
    if (![ax, ay, az, bx, by, bz, cx, cy, cz].every(Number.isFinite)) hasNonFinite = true;
    sixVolumes += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
    const keys = [key(a), key(b), key(c)];
    if (keys[0] === keys[1] || keys[1] === keys[2] || keys[0] === keys[2]) continue;
    for (let e = 0; e < 3; e++) {
      const [p, q] = [keys[e], keys[(e + 1) % 3]];
      const forward = p < q;
      const edge = forward ? `${p}|${q}` : `${q}|${p}`;
      const runs = edges.get(edge) ?? [0, 0];
      runs[forward ? 0 : 1]++;
      edges.set(edge, runs);
    }
  }
  let boundaryEdges = 0;
  let nonManifoldEdges = 0;
  let misorientedEdges = 0;
  for (const [forward, backward] of edges.values()) {
    const total = forward + backward;
    if (total === 1) boundaryEdges++;
    else if (total > 2) nonManifoldEdges++;
    else if (forward !== 1) misorientedEdges++;
  }
  return {
    triangles: count,
    boundaryEdges,
    nonManifoldEdges,
    misorientedEdges,
    signedVolumeMm3: sixVolumes / 6,
    hasNonFinite,
  };
}

/** A solid's surface as it would be exported. */
export function exportMeshStats(solid: Shape3D): SurfaceStats {
  const tessellated = mesh(solid, {
    tolerance: EXPORT_TOLERANCE,
    angularTolerance: EXPORT_ANGULAR_TOLERANCE_RAD,
  });
  return surfaceStats(tessellated.vertices, tessellated.triangles);
}
