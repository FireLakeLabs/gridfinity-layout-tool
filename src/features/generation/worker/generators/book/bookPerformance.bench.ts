import { beforeAll, test } from 'vitest';
import { bookInlayFonts } from '@/shared/utils/bookInlays';
import { FULL_BOOK_BED, fullBookFixture } from '@/test/fullBookFixture';
import { loadTestFonts } from '@/test/loadTestFonts';
import { startThreadTimer } from '@/test/threadTime';
import type { MeshData } from '../../../bridge/types';
import { serializeBookMesh } from '../../handlers/bookMeshExportHandler';
import { initBrepjs } from '../__kernel-tests__/wasmInit';
import { clearBaseplateCaches } from '../baseplateCaches';
import { clearAllCaches } from '../shapeCache';
import { generateBook } from './bookGenerator';
import { prepareDraftPreview, prepareExactPreview } from './bookPerformance.testUtils';

const structure = fullBookFixture();
const coldSamples = { iterations: 3, time: 0, warmup: false };
const previewSamples = { iterations: 10, time: 0, warmup: false };

beforeAll(async () => {
  await initBrepjs();
  await loadTestFonts(bookInlayFonts(structure));
}, 30_000);

function threadCpuSample(run: () => void) {
  return () => {
    const elapsed = startThreadTimer();
    run();
    return { overriddenDuration: elapsed() };
  };
}

test(
  'largest decorated book with a latch and half pockets',
  { timeout: 600_000 },
  async ({ bench }) => {
    let mesh: MeshData | undefined;
    await bench(
      'generation (cold shape caches)',
      {
        async: false,
        beforeEach: () => {
          clearAllCaches();
          clearBaseplateCaches();
        },
      },
      threadCpuSample(() => {
        mesh = generateBook(structure, () => {});
      })
    ).run(coldSamples);
    if (!mesh) throw new Error('Missing benchmark mesh');
    const generated = mesh;

    await bench(
      'draft preview',
      { async: false },
      threadCpuSample(() => prepareDraftPreview(structure))
    ).run(previewSamples);
    const { plan, layout } = prepareDraftPreview(structure);
    await bench(
      'exact preview',
      { async: false },
      threadCpuSample(() => prepareExactPreview(generated, plan, layout))
    ).run(previewSamples);

    const { parts } = prepareExactPreview(generated, plan, layout);
    await bench(
      '3MF export (cold bin caches)',
      { async: false, beforeEach: clearAllCaches },
      threadCpuSample(() => serializeBookMesh({ structure, parts, bed: FULL_BOOK_BED }))
    ).run(coldSamples);
  }
);
