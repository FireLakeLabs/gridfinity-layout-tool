import { beforeAll, expect, it } from 'vitest';
import { listBookShellBodies } from '@/shared/utils/bookBodies';
import { bookInlayFonts } from '@/shared/utils/bookInlays';
import { FULL_BOOK_BED, fullBookFixture } from '@/test/fullBookFixture';
import { loadTestFonts } from '@/test/loadTestFonts';
import { startThreadTimer } from '@/test/threadTime';
import { timeBudget } from '@/test/timeBudget';
import { serializeBookMesh } from '../../handlers/bookMeshExportHandler';
import { initBrepjs } from '../__kernel-tests__/wasmInit';
import { generateBook } from './bookGenerator';
import { prepareDraftPreview, prepareExactPreview } from './bookPerformance.testUtils';

const structure = fullBookFixture();

beforeAll(async () => {
  await initBrepjs();
  await loadTestFonts(bookInlayFonts(structure));
}, 30_000);

it(
  'bounds the largest decorated book with a latch and half pockets',
  { timeout: timeBudget(300_000) },
  ({ annotate }) => {
    const generation = startThreadTimer();
    const mesh = generateBook(structure, () => {});
    const generationMs = generation();
    expect(mesh.triangleCount).toBeGreaterThan(0);

    const draft = startThreadTimer();
    const { plan, issues, proxy, layout } = prepareDraftPreview(structure);
    const draftMs = draft();

    const preview = startThreadTimer();
    const { parts, bounds, deriveEdges } = prepareExactPreview(mesh, plan, layout);
    const previewMs = preview();

    expect(issues).toEqual({});
    expect(proxy.faceGroups).toHaveLength(listBookShellBodies(structure).length);
    expect(bounds.max.every(Number.isFinite)).toBe(true);
    expect(deriveEdges).toBe(false);

    const write = startThreadTimer();
    const file = serializeBookMesh({ structure, parts, bed: FULL_BOOK_BED });
    const exportMs = write();
    expect(file.fileName).toMatch(/_plates\.zip$/);
    expect(file.data.byteLength).toBeGreaterThan(0);

    annotate(
      `Generation ${generationMs.toFixed(0)} ms, draft ${draftMs.toFixed(0)} ms, exact preview ${previewMs.toFixed(0)} ms, export ${exportMs.toFixed(0)} ms, ${mesh.triangleCount} triangles`
    );
    // Allow for shared-runner variation and outliers. Compare smaller changes
    // with ../__bench__/book-baseline.json.
    expect(generationMs).toBeLessThan(timeBudget(240_000));
    expect(draftMs).toBeLessThan(timeBudget(100));
    expect(previewMs).toBeLessThan(timeBudget(150));
    expect(exportMs).toBeLessThan(timeBudget(12_000));
  }
);
