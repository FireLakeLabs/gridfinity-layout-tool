import { BOOK_TEXT_ROLES } from '@/shared/types/book';
import type { BookArtPoint, BookDecoration, BookPanelDecoration } from '@/shared/types/bookJacket';
import { BOOK_ART_MAX_MM } from '@/shared/types/bookJacket';
import { BOOK_INLAY_MIN_CAP_HEIGHT_MM } from '@/shared/constants/bookFit';
import { BOOK_TEXT_CAP_RANGE } from '@/shared/types/book';
import { artBounds } from './bookArt';
import { bookDecorationIndex, bookDecorationRole } from './bookBodies';
import type { BookInlay } from './bookInlays';
import { placeBookArt } from './bookInlays';
import type { BookPlan } from './bookPlan';
import { clamp } from './math';

export function moveBookPanel(
  plan: BookPlan,
  inlays: readonly BookInlay[],
  index: number,
  previous: BookPanelDecoration,
  next: BookPanelDecoration
) {
  const { structure } = plan;
  const oldFace = plan.jacket.faces[previous.face];
  const newFace = plan.jacket.faces[next.face];
  const before = placeBookArt(previous, oldFace);
  const after = placeBookArt(next, newFace);
  const oldFill = artBounds(before.regions[1].outer);
  const newFill = artBounds(after.regions[1].outer);
  const scale = Math.min(
    (newFill.xMax - newFill.xMin) / (oldFill.xMax - oldFill.xMin),
    (newFill.yMax - newFill.yMin) / (oldFill.yMax - oldFill.yMin)
  );
  const decorations = [...structure.jacket.decorations];
  const text = { ...structure.text };
  decorations[index] = next;
  if (!Number.isFinite(scale) || scale <= 0)
    return { jacket: { ...structure.jacket, decorations }, text };
  for (const inlay of inlays) {
    if (inlay.panelHost !== bookDecorationRole(index)) continue;
    const at = bookDecorationIndex(inlay.role);
    const item = at === null ? undefined : decorations[at];
    const textRole = BOOK_TEXT_ROLES.find((role) => role === inlay.role);
    const field = textRole ? text[textRole] : item?.kind === 'text' ? item : undefined;
    const bounds =
      inlay.kind === 'shape' ? artBounds(inlay.regions.flatMap(({ outer }) => outer)) : inlay.type;
    const sizeFactor = field
      ? clamp(field.capHeightMm * scale, BOOK_INLAY_MIN_CAP_HEIGHT_MM, BOOK_TEXT_CAP_RANGE.max) /
        field.capHeightMm
      : item?.kind === 'art'
        ? Math.min(BOOK_ART_MAX_MM, Math.max(1, item.sizeMm * scale)) / item.sizeMm
        : 1;
    const w =
      ('xMax' in bounds
        ? bounds.xMax - bounds.xMin
        : inlay.kind === 'text' && inlay.turn
          ? bounds.maxY - bounds.minY
          : bounds.maxX - bounds.minX) * sizeFactor;
    const h =
      ('xMax' in bounds
        ? bounds.yMax - bounds.yMin
        : inlay.kind === 'text' && inlay.turn
          ? bounds.maxX - bounds.minX
          : bounds.maxY - bounds.minY) * sizeFactor;
    const center: BookArtPoint = {
      x: after.center.x + (inlay.center.x - before.center.x) * scale,
      y: after.center.y + (inlay.center.y - before.center.y) * scale,
    };
    const travel = (atMm: number, span: number, ink: number) =>
      span > ink ? clamp((100 * (atMm - ink / 2)) / (span - ink), 0, 100) : 50;
    const placement = {
      face: next.face,
      x: travel(center.x, newFace.width, w),
      y: travel(center.y, newFace.height, h),
      turn: inlay.kind === 'text' ? inlay.turn : (item?.turn ?? 0),
    };
    if (textRole && field) {
      text[textRole] = { ...field, capHeightMm: field.capHeightMm * sizeFactor, placement };
    }
    if (at === null || !item || item.kind === 'panel') continue;
    const move: BookDecoration = { ...item, ...placement };
    if (move.kind === 'art') decorations[at] = { ...move, sizeMm: move.sizeMm * sizeFactor };
    else if (move.kind === 'text')
      decorations[at] = { ...move, capHeightMm: move.capHeightMm * sizeFactor };
    else decorations[at] = move;
  }
  return { jacket: { ...structure.jacket, decorations }, text };
}
