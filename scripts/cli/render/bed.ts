import type { RenderMesh } from './raster';

export function addBedOutline(mesh: RenderMesh, bed: { x: number; y: number }): RenderMesh {
  const x = bed.x / 2;
  const y = bed.y / 2;
  const line = Math.min(bed.x, bed.y) / 160;
  const rectangles = [
    [-x, -y, x, -y + line],
    [-x, y - line, x, y],
    [-x, -y + line, -x + line, y - line],
    [x - line, -y + line, x, y - line],
  ];
  const vertices = new Float32Array(mesh.vertices.length + 48);
  const normals = new Float32Array(vertices.length);
  const indices = new Uint32Array(mesh.indices.length + 24);
  vertices.set(mesh.vertices);
  normals.set(mesh.normals);
  indices.set(mesh.indices);
  rectangles.forEach(([left, bottom, right, top], index) => {
    const z = -0.08;
    const offset = mesh.vertices.length + index * 12;
    vertices.set([left, bottom, z, right, bottom, z, right, top, z, left, top, z], offset);
    normals.set([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], offset);
    const vertex = offset / 3;
    indices.set(
      [vertex, vertex + 1, vertex + 2, vertex, vertex + 2, vertex + 3],
      mesh.indices.length + index * 6
    );
  });
  return {
    vertices,
    normals,
    indices,
    groups: [
      ...mesh.groups,
      { start: mesh.indices.length, count: 24, color: '#a5a9b1', name: 'Print bed outline' },
    ],
  };
}
