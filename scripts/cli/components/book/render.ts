import { joinBookParts } from '@/shared/utils/bookMesh';
import { BOOK_IDENTITY_MOVE, bookPlacementMove } from '@/shared/utils/bookMoves';
import type { BookMove } from '@/shared/utils/bookMoves';
import type { inspectBook } from './inspect';
import type { BookDesignMesh } from './mesh';
import { poseBookMesh } from '../../render';
import type { ContactSheetTile, RenderMesh, RenderView } from '../../render';
import { addBedOutline } from '../../render/bed';

function withBins(
  shell: RenderMesh | undefined,
  bins: readonly BookDesignMesh['bins'][number][],
  moves: ReadonlyMap<string, BookMove>
): RenderMesh {
  if (shell && bins.length === 0) return shell;
  const joined = joinBookParts([...(shell ? [shell] : []), ...bins.map(({ mesh }) => mesh)]);
  const groups = bins.map(({ bin, color, position }, index) => ({
    ...joined.faceGroups[index + (shell ? 1 : 0)],
    name: bin.label || bin.id,
    color,
    move: moves.get(bin.id) ?? { ...BOOK_IDENTITY_MOVE, t: position },
  }));
  return { ...joined, groups: [...(shell?.groups ?? []), ...groups] };
}

export function renderBookTiles(
  built: BookDesignMesh,
  inspected: Awaited<ReturnType<typeof inspectBook>>,
  pose: string,
  view: RenderView
): readonly ContactSheetTile[] {
  const {
    plan,
    layout,
    report: { bedMm: bed },
  } = inspected;
  const draft = built.quality === 'draft';
  if (pose === 'closed' || pose === 'open') {
    const shell = poseBookMesh(built.mesh, plan, { pose, draft });
    const mesh = pose === 'open' ? withBins(shell, built.bins, new Map()) : shell;
    return [{ mesh, caption: pose, view }];
  }
  const shellTiles = layout.shell.plates.map((plate, index) => {
    const posed = poseBookMesh(built.mesh, plan, {
      pose: 'plate',
      bed,
      draft,
      layout: { fits: true, plates: [plate] },
    });
    const pieces = new Set(plate.placements.map(({ piece }) => piece));
    const indices: number[] = [];
    const groups = posed.groups.flatMap((group, body) => {
      if (!pieces.has(built.bodies[body].piece)) return [];
      const start = indices.length;
      for (const vertex of posed.indices.subarray(group.start, group.start + group.count))
        indices.push(vertex);
      return [{ ...group, start }];
    });
    return {
      mesh: addBedOutline({ ...posed, indices: Uint32Array.from(indices), groups }, bed),
      caption: `Plate ${index + 1}`,
      view,
    };
  });
  const binTiles = draft
    ? []
    : layout.bins.map(({ placements }, index) => {
        const moves = new Map(
          placements.map((placement) => [placement.bin.id, bookPlacementMove(placement)])
        );
        const mesh = withBins(
          undefined,
          built.bins.filter(({ bin }) => moves.has(bin.id)),
          moves
        );
        return {
          mesh: addBedOutline(mesh, bed),
          caption: `Plate ${shellTiles.length + index + 1}`,
          view,
        };
      });
  return [...shellTiles, ...binTiles];
}
