import { bookBodyName, listBookBodies, listBookShellBodies } from '@/shared/utils/bookBodies';
import { BOOK_FACE_TAG_BASE } from '@/shared/utils/bookMesh';
import type { BookFaceGroup, BookPartMesh } from '@/shared/utils/bookMesh';
import { bookGroupMove, DEFAULT_BOOK_VIEW } from '@/shared/utils/bookMoves';
import type { BookView } from '@/shared/utils/bookMoves';
import type { BookPlan } from '@/shared/utils/bookPlan';
import { planBookPlates } from '@/shared/utils/bookPlates';
import type { BookBedSize, BookPlateLayout } from '@/shared/utils/bookPlates';
import type { RenderMesh } from './raster';
import type { RenderView } from './views';

export const BOOK_RENDER_VIEWS = {
  closed: { direction: [-0.55, -0.85, 1.45] },
  open: { direction: [0.65, -0.85, 1.05] },
  plate: { direction: [0, -0.38, 1] },
} as const satisfies Record<string, RenderView>;

export interface BookRenderPose {
  readonly pose?: 'closed' | 'open' | 'plate';
  readonly openDeg?: number;
  readonly draft?: boolean;
  readonly bed?: BookBedSize;
  /** Use the caller's plate arrangement if it has already selected one. */
  readonly layout?: BookPlateLayout;
}

export function poseBookMesh(
  mesh: BookPartMesh & { readonly faceGroups: readonly BookFaceGroup[] },
  plan: BookPlan,
  options: BookRenderPose = {}
): RenderMesh {
  const pose = options.pose ?? 'closed';
  const bed = options.bed ?? { x: 270, y: 270 };
  const layout = options.layout ?? planBookPlates(plan, bed);
  const view: BookView = { pose, openDeg: options.openDeg ?? DEFAULT_BOOK_VIEW.openDeg };
  const bodies = (options.draft ? listBookShellBodies : listBookBodies)(plan.structure);
  const tags = new Set(mesh.faceGroups.map(({ tag }) => tag));
  if (mesh.faceGroups.length !== bodies.length || tags.size !== bodies.length) {
    throw new Error('Book mesh groups do not match the plan bodies');
  }
  return {
    vertices: mesh.vertices,
    normals: mesh.normals,
    indices: mesh.indices,
    groups: mesh.faceGroups.map(({ start, count, tag }) => {
      const body = bodies.at(tag - BOOK_FACE_TAG_BASE);
      if (tag < BOOK_FACE_TAG_BASE || !body) throw new Error(`Unrecognized book body tag ${tag}`);
      return {
        start,
        count,
        name: bookBodyName(body.role, plan.structure),
        color: plan.structure.colors[body.toolhead],
        move: bookGroupMove(plan, body.group, view, layout, bed),
      };
    }),
  };
}
