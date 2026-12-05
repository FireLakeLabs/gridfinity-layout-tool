import { BOOK_HINGE_AXIS_Z_MM, BOOK_HINGE_KNUCKLE_RADIUS_MM } from '@/shared/constants/bookFit';
import { BOOK_LID_PANEL_DEPTH_MM } from '@/shared/constants/bookShell';
import type { BookPlan } from './bookPlan';
import type { BookPieceId, BookStructure, BookToolhead } from '@/shared/types/book';
import type { BookInlay } from './bookInlays';
import {
  bookDecorationIndex,
  bookDecorationRole,
  bookInkHost,
  bookInkToolhead,
  isBookOutline,
  listBookBodies,
} from './bookBodies';

function toolOrders(tools: readonly BookToolhead[]): BookToolhead[][] {
  if (!tools.length) return [[]];
  return tools.flatMap((tool) =>
    toolOrders(tools.filter((other) => other !== tool)).map((rest) => [tool, ...rest])
  );
}

export function bookFirstLayer(
  structure: BookStructure,
  pieces: readonly BookPieceId[],
  inlays: readonly BookInlay[] = []
) {
  const bodies = listBookBodies(structure).filter((body) => pieces.includes(body.piece));
  return orderBookPlateTools(
    bookFirstLayerEdges(structure, pieces, inlays),
    bodies.map(({ toolhead }) => toolhead)
  );
}

export function bookFirstLayerEdges(
  structure: BookStructure,
  pieces: readonly BookPieceId[],
  inlays: readonly BookInlay[] = []
) {
  const edges = listBookBodies(structure)
    .filter(({ piece }) => pieces.includes(piece))
    .flatMap((body) => {
      const host = bookInkHost(body.role, structure);
      if (!host) return [];
      const hostTool = structure.toolheads[host];
      const index = bookDecorationIndex(body.role);
      const outline =
        index !== null && isBookOutline(body.role)
          ? bookInkToolhead(structure, bookDecorationRole(index))
          : null;
      return [
        { ink: body.toolhead, host: hostTool },
        ...(outline !== null && outline !== hostTool
          ? [{ ink: body.toolhead, host: outline }]
          : []),
      ];
    });
  for (const { role, face, panelHost } of inlays) {
    if (!panelHost || !pieces.includes(face === 'frontCover' ? 'lid' : 'base')) continue;
    const ink = bookInkToolhead(structure, role);
    const host = bookInkToolhead(structure, panelHost);
    if (ink !== null && host !== null && ink !== host) edges.push({ ink, host });
  }
  return edges;
}

export function orderBookPlateTools(
  edges: readonly { ink: BookToolhead; host: BookToolhead }[],
  toolheads: readonly BookToolhead[]
) {
  if (!edges.length) return { order: undefined, conflict: false };

  // Four tools give at most 24 orders. Even a cycle can keep some inks first.
  const tools = [...new Set(toolheads)].sort((a, b) => a - b);
  let order: BookToolhead[] = [];
  let score = -1;
  for (const candidate of toolOrders(tools)) {
    const matches = edges.filter(
      ({ ink, host }) => candidate.indexOf(ink) < candidate.indexOf(host)
    ).length;
    if (matches > score) {
      order = candidate;
      score = matches;
    }
    if (score === edges.length) break;
  }
  return { order, conflict: score < edges.length };
}

/** Last Z with a material change, including a change between single-tool layers. */
export function bookToolChangeHeight(plan: BookPlan, pieces: readonly BookPieceId[]): number {
  const shellTop = Math.max(
    plan.coverThicknessMm,
    BOOK_HINGE_AXIS_Z_MM + BOOK_HINGE_KNUCKLE_RADIUS_MM
  );
  const shell = plan.structure.toolheads;
  const zones = [];
  if (pieces.includes('base')) {
    zones.push(
      [0, shellTop, shell.backCover],
      [plan.coverThicknessMm, plan.latch?.zMax ?? plan.z.wallTop, shell.pageBlock]
    );
  }
  if (pieces.includes('lid')) {
    zones.push(
      [0, shellTop, shell.frontCover],
      [plan.coverThicknessMm, plan.coverThicknessMm + BOOK_LID_PANEL_DEPTH_MM, shell.lidPanel]
    );
  }
  if (pieces.includes('spine')) zones.push([0, shellTop, shell.spine]);
  for (const body of listBookBodies(plan.structure)) {
    if (pieces.includes(body.piece) && bookInkHost(body.role, plan.structure)) {
      zones.push([0, plan.inlayDepthMm, body.toolhead]);
    }
  }

  const levels = [...new Set(zones.flatMap(([from, to]) => [from, to]))].sort((a, b) => a - b);
  let previous: Set<number> | null = null;
  let height = 0;
  for (let i = 1; i < levels.length; i++) {
    const bottom = levels[i - 1];
    const top = levels[i];
    const active = new Set(
      zones.filter(([from, to]) => from < top && to > bottom).map((zone) => zone[2])
    );
    if (active.size > 1) height = top;
    else if (previous && active.size && ![...active].some((tool) => previous?.has(tool)))
      height = bottom;
    previous = active;
  }
  return height;
}
