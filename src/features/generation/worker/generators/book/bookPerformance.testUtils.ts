import { BufferAttribute, BufferGeometry, EdgesGeometry } from 'three';
import { CREASE_ANGLE_DEG } from '@/shared/constants/tessellation';
import type { BookItemStructure } from '@/shared/types/book';
import { listBookBodies } from '@/shared/utils/bookBodies';
import { planBookInlays } from '@/shared/utils/bookInlays';
import { splitBookMesh } from '@/shared/utils/bookMesh';
import { bookGroupMove } from '@/shared/utils/bookMoves';
import { planBookPlates } from '@/shared/utils/bookPlates';
import type { BookPlateLayout } from '@/shared/utils/bookPlates';
import { resolveBookPlan } from '@/shared/utils/bookPlan';
import type { BookPlan } from '@/shared/utils/bookPlan';
import { buildBookProxyMesh } from '@/shared/utils/bookProxy';
import { bookViewBounds, shouldOutlineBookMesh } from '@/shared/utils/bookView';
import { FULL_BOOK_BED } from '@/test/fullBookFixture';
import type { MeshData } from '../../../bridge/types';
import { getTypeMeasurer } from '../textBuilder';

export function prepareDraftPreview(structure: BookItemStructure) {
  const plan = resolveBookPlan(structure);
  const { issues } = planBookInlays(plan, getTypeMeasurer());
  const proxy = buildBookProxyMesh(plan);
  const layout = planBookPlates(plan, FULL_BOOK_BED);
  return { plan, issues, proxy, layout };
}

export function prepareExactPreview(mesh: MeshData, plan: BookPlan, layout: BookPlateLayout) {
  const bodies = listBookBodies(plan.structure);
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
  return { parts, bounds, deriveEdges };
}
