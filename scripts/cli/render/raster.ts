import type { BookFaceGroup, BookPartMesh } from '@/shared/utils/bookMesh';
import { applyBookMove } from '@/shared/utils/bookMoves';
import type { BookMove } from '@/shared/utils/bookMoves';
import { validateSize } from './png';
import type { RgbImage } from './png';
import { cameraAxes, dot, NAMED_VIEWS } from './views';
import type { NamedView, RenderView, Vec3 } from './views';

export interface RenderGroup extends Pick<BookFaceGroup, 'start' | 'count'> {
  readonly name: string;
  /** Hex sRGB, #RGB or #RRGGBB. */
  readonly color: string;
  readonly move?: BookMove;
}

export interface RenderMesh extends BookPartMesh {
  /** Triangle-aligned ranges in indices. Together they cover the mesh exactly once. */
  readonly groups: readonly RenderGroup[];
}

export interface RenderOptions {
  readonly width?: number;
  readonly height?: number;
  readonly view?: NamedView | RenderView;
  /** Samples per axis, from 1 to 4. */
  readonly supersample?: number;
  readonly shadow?: boolean;
  readonly edges?: boolean;
}

export const RENDER_BACKGROUND = [247, 248, 250] as const;
const KEY: Vec3 = [-0.4, 0.8, 0.4472135955];
const FILL: Vec3 = [0.74, 0.15, 0.6556676];

function parseColor(color: string): Vec3 {
  if (!/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(color)) throw new Error(`Invalid mesh color ${color}`);
  const hex = color.length === 4 ? color.slice(1).replace(/./g, '$&$&') : color.slice(1);
  const packed = Number.parseInt(hex, 16);
  return [packed >> 16, (packed >> 8) & 255, packed & 255];
}

function validateMesh({ vertices, normals, indices, groups }: RenderMesh): RenderGroup[] {
  if (vertices.length % 3 !== 0 || vertices.length !== normals.length || indices.length === 0) {
    throw new Error('Expected a nonempty indexed mesh with one normal per vertex');
  }
  const sorted = [...groups].sort((a, b) => a.start - b.start);
  let covered = 0;
  for (const { start, count } of sorted) {
    if (start !== covered || !Number.isInteger(count) || count <= 0 || count % 3 !== 0) {
      throw new Error('Mesh groups must cover contiguous triangle ranges');
    }
    covered += count;
  }
  if (covered !== indices.length) throw new Error('Mesh groups must cover the entire index array');
  return sorted;
}

type Camera = ReturnType<typeof cameraAxes>;

interface Frame {
  readonly minU: number;
  readonly maxU: number;
  readonly minV: number;
  readonly maxV: number;
  readonly minDepth: number;
  readonly footprint: { readonly center: Vec3; readonly halfX: number; readonly halfY: number };
}

function vectorAt(values: Float32Array, index: number): Vec3 {
  const offset = index * 3;
  return [values[offset], values[offset + 1], values[offset + 2]];
}

function frameMesh(mesh: RenderMesh, groups: readonly RenderGroup[], camera: Camera): Frame {
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  let minDepth = Infinity;
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  const seen = new Uint32Array(mesh.vertices.length / 3);
  groups.forEach(({ start, count, move }, group) => {
    for (let at = start; at < start + count; at++) {
      const index = mesh.indices[at];
      if (seen[index] === group + 1) continue;
      seen[index] = group + 1;
      const local = vectorAt(mesh.vertices, index);
      const world = move ? applyBookMove(move, local) : local;
      if (!world.every(Number.isFinite)) throw new Error('Invalid mesh vertex or group transform');
      for (let axis = 0; axis < 3; axis++) {
        lo[axis] = Math.min(lo[axis], world[axis]);
        hi[axis] = Math.max(hi[axis], world[axis]);
      }
      const u = dot(world, camera.right);
      const v = dot(world, camera.up);
      minU = Math.min(minU, u);
      maxU = Math.max(maxU, u);
      minV = Math.min(minV, v);
      maxV = Math.max(maxV, v);
      minDepth = Math.min(minDepth, dot(world, camera.near));
    }
  });
  return {
    minU,
    maxU,
    minV,
    maxV,
    minDepth,
    footprint: {
      center: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]],
      halfX: (hi[0] - lo[0]) / 2,
      halfY: (hi[1] - lo[1]) / 2,
    },
  };
}

interface Surface extends RgbImage {
  readonly depth: Float32Array;
}

function paintTriangle(
  surface: Surface,
  projected: Float64Array,
  a: number,
  b: number,
  c: number,
  color: Vec3
): void {
  const ax = projected[a];
  const ay = projected[a + 1];
  const bx = projected[b] - ax;
  const by = projected[b + 1] - ay;
  const cx = projected[c] - ax;
  const cy = projected[c + 1] - ay;
  const area = bx * cy - by * cx;
  if (Math.abs(area) < 1e-10) return;

  const { width, height, depth, pixels } = surface;
  const left = Math.max(0, Math.ceil(ax + Math.min(0, bx, cx) - 0.5));
  const right = Math.min(width - 1, Math.floor(ax + Math.max(0, bx, cx) - 0.5));
  const top = Math.max(0, Math.ceil(ay + Math.min(0, by, cy) - 0.5));
  const bottom = Math.min(height - 1, Math.floor(ay + Math.max(0, by, cy) - 0.5));
  const az = projected[a + 2];
  const bz = projected[b + 2] - az;
  const cz = projected[c + 2] - az;
  const light = projected[a + 3];
  const lightB = projected[b + 3] - light;
  const lightC = projected[c + 3] - light;
  const stepB = cy / area;
  const stepC = -by / area;
  // Include shared borders despite roundoff. The depth test keeps equal-depth
  // triangles from repainting a shared sample.
  const limit = -1e-9;
  for (let y = top; y <= bottom; y++) {
    const dy = y + 0.5 - ay;
    const dx = left + 0.5 - ax;
    let wb = (dx * cy - dy * cx) / area;
    let wc = (bx * dy - by * dx) / area;
    let offset = y * width + left;
    for (let x = left; x <= right; x++, offset++, wb += stepB, wc += stepC) {
      if (wb < limit || wc < limit || 1 - wb - wc < limit) continue;
      const z = Math.fround(az + wb * bz + wc * cz);
      if (z <= depth[offset]) continue;
      depth[offset] = z;
      const shade = light + wb * lightB + wc * lightC;
      const pixel = offset * 3;
      pixels[pixel] = Math.round(color[0] * shade);
      pixels[pixel + 1] = Math.round(color[1] * shade);
      pixels[pixel + 2] = Math.round(color[2] * shade);
    }
  }
}

function lightAt(normal: Vec3, camera: Camera): number {
  const length = Math.hypot(...normal);
  if (!Number.isFinite(length) || length < 1e-8) return 0.73;
  const n: Vec3 = [
    dot(normal, camera.right) / length,
    dot(normal, camera.up) / length,
    dot(normal, camera.near) / length,
  ];
  return 0.63 + 0.3 * Math.max(0, dot(n, KEY)) + 0.07 * Math.max(0, dot(n, FILL));
}

function paintMesh(
  surface: Surface,
  mesh: RenderMesh,
  groups: readonly RenderGroup[],
  camera: Camera,
  frame: Frame,
  scale: number
): void {
  const midU = (frame.minU + frame.maxU) / 2;
  const midV = (frame.minV + frame.maxV) / 2;
  const projected = new Float64Array((mesh.vertices.length / 3) * 4);
  const seen = new Uint32Array(mesh.vertices.length / 3);
  groups.forEach(({ start, count, color, move }, group) => {
    const rgb = parseColor(color);
    for (let at = start; at < start + count; at += 3) {
      for (let corner = 0; corner < 3; corner++) {
        const index = mesh.indices[at + corner];
        if (seen[index] === group + 1) continue;
        seen[index] = group + 1;
        const local = vectorAt(mesh.vertices, index);
        const n = vectorAt(mesh.normals, index);
        const world = move ? applyBookMove(move, local) : local;
        const normal = move ? applyBookMove({ r: move.r, t: [0, 0, 0] }, n) : n;
        const p = index * 4;
        projected[p] = (dot(world, camera.right) - midU) * scale + surface.width / 2;
        projected[p + 1] = (midV - dot(world, camera.up)) * scale + surface.height / 2;
        projected[p + 2] = (dot(world, camera.near) - frame.minDepth) * scale;
        projected[p + 3] = lightAt(normal, camera);
      }
      paintTriangle(
        surface,
        projected,
        mesh.indices[at] * 4,
        mesh.indices[at + 1] * 4,
        mesh.indices[at + 2] * 4,
        rgb
      );
    }
  });
}

function groundShade(frame: Frame, camera: Camera, scale: number, width: number, height: number) {
  const { center, halfX, halfY } = frame.footprint;
  const x = width / 2 + (dot(center, camera.right) - (frame.minU + frame.maxU) / 2) * scale;
  const y = height / 2 + ((frame.minV + frame.maxV) / 2 - dot(center, camera.up)) * scale;
  // Project the ground ellipse into camera space. A small screen-space blur
  // keeps the grounding visible for an elevation with an edge-on ground plane.
  const a = halfX * scale * camera.right[0];
  const b = halfY * scale * camera.right[1];
  const c = halfX * scale * camera.up[0];
  const d = halfY * scale * camera.up[1];
  const blur = Math.max(1, Math.min(width, height) * 0.014);
  const xx = a * a + b * b + blur * blur;
  const yy = c * c + d * d + blur * blur;
  const xy = -a * c - b * d;
  const determinant = xx * yy - xy * xy;
  return (px: number, py: number): number => {
    const dx = px - x;
    const dy = py - y;
    const radius = (yy * dx * dx - 2 * xy * dx * dy + xx * dy * dy) / determinant;
    return 34 * Math.max(0, 1 - radius / 2.8) ** 2;
  };
}

function resolveSamples(
  surface: Surface,
  width: number,
  height: number,
  samples: number,
  shadeGround: (x: number, y: number) => number,
  edges: boolean
): RgbImage {
  const pixels = new Uint8Array(width * height * 3);
  const { depth, pixels: colors, width: pitch } = surface;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let red = 0;
      let green = 0;
      let blue = 0;
      const first = y * samples * pitch + x * samples;
      const shadow = shadeGround(x + 0.5, y + 0.5);
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const at = first + sy * pitch + sx;
          const z = depth[at];
          if (z === -Infinity) {
            red += RENDER_BACKGROUND[0] - shadow;
            green += RENDER_BACKGROUND[1] - shadow;
            blue += RENDER_BACKGROUND[2] - shadow;
          } else {
            const edge =
              edges &&
              (z - depth[at - 1] > 3 ||
                z - depth[at + 1] > 3 ||
                z - depth[at - pitch] > 3 ||
                z - depth[at + pitch] > 3);
            const shade = edge ? 0.75 : 1;
            red += colors[at * 3] * shade;
            green += colors[at * 3 + 1] * shade;
            blue += colors[at * 3 + 2] * shade;
          }
        }
      }
      const offset = (y * width + x) * 3;
      const count = samples * samples;
      pixels[offset] = Math.round(red / count);
      pixels[offset + 1] = Math.round(green / count);
      pixels[offset + 2] = Math.round(blue / count);
    }
  }
  return { width, height, pixels };
}

export function renderRgb(mesh: RenderMesh, options: RenderOptions = {}): RgbImage {
  const {
    width = 1200,
    height = 900,
    view = 'three-quarter-front',
    supersample = 2,
    shadow = true,
    edges = false,
  } = options;
  validateSize(width, height);
  if (!Number.isInteger(supersample) || supersample < 1 || supersample > 4) {
    throw new RangeError('Supersampling must be an integer from 1 to 4');
  }
  const groups = validateMesh(mesh);
  const camera = cameraAxes(typeof view === 'string' ? NAMED_VIEWS[view] : view);
  const frame = frameMesh(mesh, groups, camera);
  const spanU = frame.maxU - frame.minU;
  const spanV = frame.maxV - frame.minV;
  if (spanU === 0 && spanV === 0) throw new Error('Mesh projects to a single point');
  const scale = 0.84 * Math.min(width / spanU, height / spanV);
  const pitch = width * supersample;
  const rows = height * supersample;
  const surface: Surface = {
    width: pitch,
    height: rows,
    pixels: new Uint8Array(pitch * rows * 3),
    depth: new Float32Array(pitch * rows).fill(-Infinity),
  };
  paintMesh(surface, mesh, groups, camera, frame, scale * supersample);
  const shadowAt = shadow ? groundShade(frame, camera, scale, width, height) : () => 0;
  return resolveSamples(surface, width, height, supersample, shadowAt, edges);
}
