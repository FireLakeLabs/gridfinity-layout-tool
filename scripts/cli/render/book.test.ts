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

it('renders asymmetric jacket artwork in reader and print orientations', async () => {
  const { bookItemStructure } = await import('@/shared/items/book/descriptor');
  const { bookGroupMove, DEFAULT_BOOK_VIEW } = await import('@/shared/utils/bookMoves');
  const { planBookPlates } = await import('@/shared/utils/bookPlates');
  const { NAMED_VIEWS } = await import('./views');
  const { listBookBodies } = await import('@/shared/utils/bookBodies');
  const { BOOK_FACE_TAG_BASE } = await import('@/shared/utils/bookMesh');
  const { OrthographicCamera, Vector3 } = await import('three');
  const structure = bookItemStructure({
    columns: 2,
    rows: 2,
    heightUnits: 5,
    colors: { 1: '#333333', 2: '#ff0000', 3: '#00ff00', 4: '#0000ff' },
    toolheads: {
      ...plan.structure.toolheads,
      frontCover: 1,
      backCover: 1,
      spine: 1,
      lidPanel: 1,
      pageBlock: 1,
    },
    jacket: {
      bands: null,
      pageTexture: false,
      decorations: (['frontCover', 'backCover', 'spine'] as const).map((face, index) => ({
        kind: 'art' as const,
        face,
        x: 50,
        y: 50,
        turn: 0 as const,
        sizeMm: 12,
        toolhead: ([2, 3, 4] as const)[index],
        regions: [
          {
            outer: [
              { x: 0, y: 0 },
              { x: 0.3, y: 0 },
              { x: 0.3, y: 0.7 },
              { x: 1, y: 0.7 },
              { x: 1, y: 1 },
              { x: 0, y: 1 },
            ],
            holes: [],
          },
        ],
      })),
    },
  });
  const model = resolveBookPlan(structure);
  const geometry = meshBookBox(model);
  const bodies = listBookBodies(model.structure);
  const bed = { x: 270, y: 270 };
  const layout = planBookPlates(model, bed);
  const cases = [
    ['closed', BOOK_RENDER_VIEWS.closed, [-0.55, -0.85, 1.45], [0, 0, 1], [0, 2]],
    ['closed', NAMED_VIEWS.bottom, [0, 0, -1], [0, 1, 0], [1]],
    ['closed', NAMED_VIEWS.top, [0, 0, 1], [0, 1, 0], [0]],
    ['closed', NAMED_VIEWS.front, [0, -1, 0], [0, 0, 1], []],
    ['closed', NAMED_VIEWS['three-quarter-front'], [-0.55, -0.85, 1.05], [0, 0, 1], [0, 2]],
    ['closed', NAMED_VIEWS['three-quarter-back'], [0.65, 0.9, 0.8], [0, 0, 1], [0]],
    ['open', BOOK_RENDER_VIEWS.open, [0.65, -0.85, 1.05], [0, 0, 1], []],
    ['plate', BOOK_RENDER_VIEWS.plate, [0, -0.38, 1], [0, 0, 1], []],
  ] as const;
  for (const [pose, view, direction, up, visible] of cases) {
    const mesh = poseBookMesh(geometry, model, { pose });
    const appView = { pose, openDeg: DEFAULT_BOOK_VIEW.openDeg };
    for (const [index, group] of mesh.groups.entries()) {
      const body = bodies[geometry.faceGroups[index].tag - BOOK_FACE_TAG_BASE];
      expect(group.move).toEqual(bookGroupMove(model, body.group, appView, layout, bed));
    }
    // Three's lookAt is the preview convention. The back view keeps the book's head
    // up while turning it over its long edge; the print layout views the uninked side.
    const camera = new OrthographicCamera();
    camera.position.set(direction[0], direction[1], direction[2]);
    camera.up.set(up[0], up[1], up[2]);
    camera.lookAt(new Vector3());
    const expected = {
      direction,
      up: new Vector3(0, 1, 0).applyQuaternion(camera.quaternion).toArray(),
    };
    const options = { width: 440, height: 350, shadow: false };
    const actual = renderRgb(mesh, { ...options, view });
    expect(actual.pixels).toEqual(renderRgb(mesh, { ...options, view: expected }).pixels);
    const colored = [0, 0, 0];
    for (let i = 0; i < actual.pixels.length; i += 3) {
      for (const channel of [0, 1, 2]) {
        if (
          actual.pixels[i + channel] > 130 &&
          [1, 2].every((other) => actual.pixels[i + ((channel + other) % 3)] < 30)
        )
          colored[channel]++;
      }
    }
    expect(colored.flatMap((count, index) => (count > 8 ? [index] : []))).toEqual(visible);
  }
}, 90_000);
