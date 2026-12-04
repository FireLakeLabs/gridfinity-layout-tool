import { beforeAll, expect, it } from 'vitest';
import { BufferAttribute, BufferGeometry, EdgesGeometry } from 'three';
import { CREASE_ANGLE_DEG } from '@/shared/constants/tessellation';
import { listBookBodies, listBookShellBodies } from '@/shared/utils/bookBodies';
import { bookInlayFonts, planBookInlays } from '@/shared/utils/bookInlays';
import { splitBookMesh } from '@/shared/utils/bookMesh';
import { bookGroupMove } from '@/shared/utils/bookMoves';
import { planBookPlates } from '@/shared/utils/bookPlates';
import { bookViewBounds, shouldOutlineBookMesh } from '@/shared/utils/bookView';
import { resolveBookPlan } from '@/shared/utils/bookPlan';
import { buildBookProxyMesh } from '@/shared/utils/bookProxy';
import { FULL_BOOK_BED, fullBookFixture } from '@/test/fullBookFixture';
import { loadTestFonts } from '@/test/loadTestFonts';
import { startThreadTimer } from '@/test/threadTime';
import { timeBudget } from '@/test/timeBudget';
import { serializeBookMesh } from '../../handlers/bookMeshExportHandler';
import { initBrepjs } from '../__kernel-tests__/wasmInit';
import { getTypeMeasurer } from '../textBuilder';
import { generateBook } from './bookGenerator';

const structure = fullBookFixture();

beforeAll(async () => {
  await initBrepjs();
  await loadTestFonts(bookInlayFonts(structure));
}, 30_000);

it(
  'bounds the largest decorated book with a latch and half pockets',
  { timeout: timeBudget(180_000) },
  ({ annotate }) => {
    const generation = startThreadTimer();
    const mesh = generateBook(structure, () => {});
    const generationMs = generation();
    expect(mesh.triangleCount).toBeGreaterThan(0);

    const draft = startThreadTimer();
    const plan = resolveBookPlan(structure);
    const { issues } = planBookInlays(plan, getTypeMeasurer());
    const proxy = buildBookProxyMesh(plan);
    const layout = planBookPlates(plan, FULL_BOOK_BED);
    const draftMs = draft();

    const preview = startThreadTimer();
    const bodies = listBookBodies(structure);
    const parts = splitBookMesh(mesh, bodies.length);
    if (!parts) throw new Error('Missing preview parts');
    const bounds = bookViewBounds(parts, bodies, (group) =>
      bookGroupMove(plan, group, { pose: 'open', openDeg: 90 }, layout, FULL_BOOK_BED)
    );
    const deriveEdges = shouldOutlineBookMesh(parts);
    for (const part of parts) {
      const geometry = new BufferGeometry()
        .setAttribute('position', new BufferAttribute(part.vertices, 3))
        .setAttribute('normal', new BufferAttribute(part.normals, 3))
        .setIndex(new BufferAttribute(part.indices, 1));
      if (deriveEdges) new EdgesGeometry(geometry, CREASE_ANGLE_DEG).dispose();
      geometry.dispose();
    }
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
    expect(generationMs).toBeLessThan(timeBudget(75_000));
    expect(draftMs).toBeLessThan(timeBudget(50));
    expect(previewMs).toBeLessThan(timeBudget(50));
    expect(exportMs).toBeLessThan(timeBudget(6000));
  }
);
