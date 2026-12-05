export type Vec3 = readonly [number, number, number];

/** Direction from the object to the camera. Meshes use Z-up coordinates. */
export interface RenderView {
  readonly direction: Vec3;
  readonly up?: Vec3;
}

export const NAMED_VIEWS = {
  'three-quarter-front': { direction: [-0.55, -0.85, 1.05] },
  'three-quarter-back': { direction: [0.65, 0.9, 0.8] },
  top: { direction: [0, 0, 1], up: [0, 1, 0] },
  bottom: { direction: [0, 0, -1], up: [0, 1, 0] },
  front: { direction: [0, -1, 0] },
  left: { direction: [-1, 0, 0], up: [0, 1, 0] },
} as const satisfies Record<string, RenderView>;

export type NamedView = keyof typeof NAMED_VIEWS;

export function turntableViews(count = 8): readonly RenderView[] {
  if (!Number.isSafeInteger(count) || count < 1) throw new RangeError('Invalid turntable count');
  return Array.from({ length: count }, (_, index) => {
    const angle = -Math.PI / 2 - Math.PI / 5 + (index * 2 * Math.PI) / count;
    return { direction: [Math.cos(angle), Math.sin(angle), 0.8] };
  });
}

export function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function unit([x, y, z]: Vec3): Vec3 {
  const length = Math.hypot(x, y, z);
  if (length === 0 || !Number.isFinite(length)) throw new RangeError('Invalid camera axes');
  return [x / length, y / length, z / length];
}

export function cameraAxes(view: RenderView): { right: Vec3; up: Vec3; near: Vec3 } {
  const near = unit(view.direction);
  const hint = view.up ?? (Math.abs(near[2]) > 0.999 ? [0, 1, 0] : [0, 0, 1]);
  const right = unit(cross(hint, near));
  return { right, up: cross(near, right), near };
}
