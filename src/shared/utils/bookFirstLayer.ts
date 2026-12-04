import type { BookPieceId, BookStructure, BookToolhead } from '@/shared/types/book';
import { BOOK_TEXT_ROLES } from '@/shared/types/book';
import { BOOK_INLAY_HOSTS, listBookBodies } from './bookBodies';

function toolOrders(tools: readonly BookToolhead[]): BookToolhead[][] {
  if (!tools.length) return [[]];
  return tools.flatMap((tool) =>
    toolOrders(tools.filter((other) => other !== tool)).map((rest) => [tool, ...rest])
  );
}

export function bookFirstLayer(structure: BookStructure, pieces: readonly BookPieceId[]) {
  const bodies = listBookBodies(structure).filter((body) => pieces.includes(body.piece));
  const edges = bodies.flatMap((body) => {
    const role = BOOK_TEXT_ROLES.find((textRole) => textRole === body.role);
    if (!role) return [];
    const hostTool = structure.toolheads[BOOK_INLAY_HOSTS[role]];
    return body.toolhead === hostTool ? [] : [{ ink: body.toolhead, host: hostTool }];
  });
  if (!edges.length) return { order: undefined, conflict: false };

  // Four tools give at most 24 orders. Even a cycle can keep some inks first.
  const tools = [...new Set(bodies.map((body) => body.toolhead))].sort((a, b) => a - b);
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
