import { beforeAll, describe, expect, it } from 'vitest';
import { meshBookBox } from '@/features/generation/worker/generators/book/bookBox';
import { resolveBookPlan } from '@/shared/utils/bookPlan';
import type { BookJoinedMesh } from '@/shared/utils/bookMesh';
import { initTestKernel } from '@/test/initTestKernel';
import { BOOK_RENDER_VIEWS, poseBookMesh } from './book';
import { renderContactSheet } from './contactSheet';
import { renderRgb, RENDER_BACKGROUND } from './raster';

const plan = resolveBookPlan();
let joined: BookJoinedMesh;

beforeAll(async () => {
  await initTestKernel();
  joined = meshBookBox(plan);
}, 60_000);

describe('Book box rendering', () => {
  it.each(['closed', 'open', 'plate'] as const)(
    'frames the real %s mesh with clear border',
    (pose) => {
      const mesh = poseBookMesh(joined, plan, { pose });
      const { pixels, width, height } = renderRgb(mesh, {
        width: 300,
        height: 225,
        view: BOOK_RENDER_VIEWS[pose],
        shadow: false,
      });
      let coverage = 0;
      let left = width;
      let right = -1;
      let top = height;
      let bottom = -1;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const at = (y * width + x) * 3;
          if (RENDER_BACKGROUND.every((color, channel) => pixels[at + channel] === color)) continue;
          coverage++;
          left = Math.min(left, x);
          right = Math.max(right, x);
          top = Math.min(top, y);
          bottom = Math.max(bottom, y);
        }
      }
      expect(coverage / (width * height)).toBeGreaterThan(0.12);
      expect(coverage / (width * height)).toBeLessThan(0.8);
      expect(Math.min(left, top, width - 1 - right, height - 1 - bottom)).toBeGreaterThan(8);
      expect(right - left).toBeGreaterThan(0.4 * width);
      expect(bottom - top).toBeGreaterThan(0.35 * height);
    }
  );

  it('composes captions and views into a single PNG', () => {
    const mesh = poseBookMesh(joined, plan);
    const options = { width: 120, height: 90, columns: 2 };
    const tiles = [
      { mesh, caption: 'Closed 0°' },
      { mesh, caption: 'Top', view: 'top' as const },
    ];
    const sheet = renderContactSheet(tiles, options);
    expect(sheet.readUInt32BE(16)).toBe(264);
    expect(sheet.readUInt32BE(20)).toBe(132);
    expect(
      renderContactSheet(
        tiles.map((tile) => ({ ...tile, caption: '' })),
        options
      )
    ).not.toEqual(sheet);
  });
});
