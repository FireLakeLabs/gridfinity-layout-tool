import { BoxGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import type { RgbImage } from './png';
import { RENDER_BACKGROUND, renderRgb } from './raster';
import type { RenderMesh } from './raster';
import { turntableViews } from './views';

function cube(): RenderMesh {
  const geometry = new BoxGeometry(1, 1, 1);
  const index = geometry.getIndex();
  if (!index) throw new Error('Expected indexed cube geometry');
  const colors = ['#0f0', '#f00', '#ff0', '#f0f', '#00f', '#0ff'];
  return {
    vertices: Float32Array.from(geometry.getAttribute('position').array),
    normals: Float32Array.from(geometry.getAttribute('normal').array),
    indices: Uint32Array.from(index.array),
    groups: geometry.groups.map(({ start, count }, side) => ({
      start,
      count,
      color: colors[side],
      name: `Face ${side}`,
    })),
  };
}

function pixel(image: RgbImage, x: number, y: number): number[] {
  const offset = (y * image.width + x) * 3;
  return [...image.pixels.subarray(offset, offset + 3)];
}

describe('renderRgb', () => {
  it('renders a square cube silhouette and resolves the near face in either triangle order', () => {
    const mesh = cube();
    const options = { width: 64, height: 64, view: 'top', shadow: false } as const;
    const image = renderRgb(mesh, options);
    expect(pixel(image, 4, 32)).toEqual([...RENDER_BACKGROUND]);
    const [r, g, b] = pixel(image, 32, 32);
    expect([r, g]).toEqual([0, 0]);
    expect(b).toBeGreaterThan(150);
    let fullBlue = 0;
    for (let i = 0; i < image.pixels.length; i += 3) {
      if (image.pixels[i] === 0 && image.pixels[i + 1] === 0) fullBlue++;
    }
    expect(fullBlue).toBe(54 * 54);

    const reversed = {
      ...mesh,
      indices: Uint32Array.from(
        mesh.groups
          .toReversed()
          .flatMap(({ start, count }) => [...mesh.indices.subarray(start, start + count)])
      ),
      groups: mesh.groups.toReversed().map((group, index) => ({ ...group, start: index * 6 })),
    };
    expect(renderRgb(reversed, options).pixels).toEqual(image.pixels);
  });

  it('keeps all three visible face colors in a corner view', () => {
    const image = renderRgb(cube(), { width: 96, height: 80, shadow: false });
    let red = 0;
    let magenta = 0;
    let blue = 0;
    for (let i = 0; i < image.pixels.length; i += 3) {
      const [r, g, b] = image.pixels.subarray(i, i + 3);
      if (g !== 0) continue;
      if (r && !b) red++;
      if (r && b) magenta++;
      if (!r && b) blue++;
    }
    expect(Math.min(red, magenta, blue)).toBeGreaterThan(100);
  });

  it('projects group translations when computing the frame', () => {
    const mesh = cube();
    const top = mesh.groups[4];
    const moved: RenderMesh = {
      ...mesh,
      indices: mesh.indices.subarray(top.start, top.start + top.count),
      groups: [
        {
          ...top,
          start: 0,
          move: { r: [1, 0, 0, 0, 0, -1, 0, 1, 0], t: [15, 30, 50] },
        },
      ],
    };
    const options = { width: 60, height: 60, view: 'front', shadow: false } as const;
    const [r, g, b] = pixel(renderRgb(moved, options), 30, 30);
    expect([r, g]).toEqual([0, 0]);
    expect(b).toBeGreaterThan(180);
  });

  it('places turntable cameras at evenly spaced angles', () => {
    const [a, b] = turntableViews(2);
    expect(a.direction[0]).toBeCloseTo(-b.direction[0]);
    expect(a.direction[1]).toBeCloseTo(-b.direction[1]);
    expect(a.direction[2]).toBe(b.direction[2]);
  });
});
