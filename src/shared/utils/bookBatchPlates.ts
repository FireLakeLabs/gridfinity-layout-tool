import { BOOK_PIECE_IDS, listBookBodies } from './bookBodies';
import { BOOK_U1_BED } from './bookBinParams';
import { bookPrintFootprints, resolveBookPlan } from './bookPlan';
import type { BookRect } from './bookPlan';
import { BOOK_PLATE_EDGE_MARGIN_MM, BOOK_PLATE_GAP_MM, turnBookRect } from './bookPlates';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import type { BookToolhead } from '@/shared/types/book';
import type { BatchBook, BatchPart, BookBatchPlacement } from '@/shared/types/bookBatch';

interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

interface Part {
  readonly book: number;
  readonly kind: BatchPart;
  readonly foot: BookRect;
  readonly tools: readonly BookToolhead[];
}

interface Placed {
  readonly part: Part;
  readonly foot: BookRect;
  readonly box: Rect;
  readonly turn: 0 | 1;
}

interface Plate {
  free: Rect[];
  placed: Placed[];
  tools: Set<BookToolhead>;
}

const GAP = BOOK_PLATE_GAP_MM;
const WIDTH = BOOK_U1_BED.x - 2 * BOOK_PLATE_EDGE_MARGIN_MM;
const DEPTH = BOOK_U1_BED.y - 2 * BOOK_PLATE_EDGE_MARGIN_MM;
const FREE_BED = { x: 0, y: 0, w: WIDTH + GAP, h: DEPTH + GAP };

function intersects(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

function contains(a: Rect, b: Rect): boolean {
  return a.x <= b.x && a.y <= b.y && a.x + a.w >= b.x + b.w && a.y + a.h >= b.y + b.h;
}

function splitFree(free: Rect[], used: Rect): Rect[] {
  const split = free.flatMap((rect) => {
    if (!intersects(rect, used)) return [rect];
    const right = rect.x + rect.w;
    const top = rect.y + rect.h;
    return [
      { ...rect, w: used.x - rect.x },
      { ...rect, x: used.x + used.w, w: right - used.x - used.w },
      { ...rect, h: used.y - rect.y },
      { ...rect, y: used.y + used.h, h: top - used.y - used.h },
    ].filter(({ w, h }) => w > 0 && h > 0);
  });
  return split.filter(
    (rect, index) =>
      !split.some(
        (other, j) => index !== j && contains(other, rect) && (j < index || !contains(rect, other))
      )
  );
}

function plateCenter(parts: readonly Placed[]): { x: number; y: number } {
  return {
    x:
      (Math.min(...parts.map(({ box }) => box.x)) +
        Math.max(...parts.map(({ box }) => box.x + box.w - GAP))) /
      2,
    y:
      (Math.min(...parts.map(({ box }) => box.y)) +
        Math.max(...parts.map(({ box }) => box.y + box.h - GAP))) /
      2,
  };
}

function towerClear(parts: readonly Placed[]): boolean {
  const center = plateCenter(parts);
  const tower = {
    x: center.x - BOOK_U1_BED.x / 2,
    y: center.y + BOOK_U1_BED.y / 2 - 60,
    w: 55,
    h: 60,
  };
  return parts.every(({ box }) => !intersects(tower, { ...box, w: box.w - GAP, h: box.h - GAP }));
}

function findSlot(
  plate: Plate,
  part: Part,
  reserveTower: boolean
): { placed: Placed; score: number } | null {
  let best: { placed: Placed; score: number } | null = null;
  const tower = reserveTower && new Set([...plate.tools, ...part.tools]).size > 1;
  for (const space of plate.free) {
    for (const turn of [0, 1] as const) {
      const foot = turnBookRect(part.foot, turn);
      const w = foot.xMax - foot.xMin + GAP;
      const h = foot.yMax - foot.yMin + GAP;
      if (w > space.w || h > space.h) continue;
      const score = Math.min(space.w - w, space.h - h);
      if (best && best.score <= score) continue;
      const placed = { part, foot, turn, box: { x: space.x, y: space.y, w, h } };
      if (tower && !towerClear([...plate.placed, placed])) continue;
      best = { placed, score };
    }
  }
  return best;
}

function pack(parts: readonly Part[], reserveTower: boolean): Plate[] | null {
  const plates: Plate[] = [];
  for (const part of parts) {
    let best: { plate: Plate; placed: Placed; score: number } | null = null;
    for (const plate of plates) {
      const slot = findSlot(plate, part, reserveTower);
      if (slot && (best === null || slot.score < best.score)) best = { plate, ...slot };
    }
    if (!best) {
      const plate: Plate = { free: [FREE_BED], placed: [], tools: new Set() };
      const slot = findSlot(plate, part, reserveTower);
      if (!slot) return null;
      plates.push(plate);
      best = { plate, ...slot };
    }
    const { plate, placed } = best;
    plate.placed.push(placed);
    part.tools.forEach((tool) => plate.tools.add(tool));
    plate.free = splitFree(plate.free, placed.box);
  }
  return plates;
}

export function planBookBatch(
  books: readonly BatchBook[],
  reserveTower: boolean
): BookBatchPlacement[][] | null {
  const parts: Part[] = books.flatMap(({ structure }, book) => {
    const plan = resolveBookPlan(structure);
    const bodies = listBookBodies(structure);
    const feet = bookPrintFootprints(plan);
    return [
      ...BOOK_PIECE_IDS.map((piece) => ({
        book,
        kind: { piece },
        foot: feet[piece],
        tools: bodies.filter((body) => body.piece === piece).map(({ toolhead }) => toolhead),
      })),
      ...structure.bins.map((bin) => {
        const pitch = plan.cellMm / plan.step;
        const x = (bin.width * pitch - GRIDFINITY_SPEC.TOLERANCE) / 2;
        const y = (bin.depth * pitch - GRIDFINITY_SPEC.TOLERANCE) / 2;
        return {
          book,
          kind: { bin },
          foot: { xMin: -x, xMax: x, yMin: -y, yMax: y },
          tools: [bin.toolhead],
        };
      }),
    ];
  });
  const width = ({ foot }: Part) => foot.xMax - foot.xMin;
  const height = ({ foot }: Part) => foot.yMax - foot.yMin;
  const candidates = [
    parts,
    [...parts].sort((a, b) => width(b) * height(b) - width(a) * height(a)),
    [...parts].sort((a, b) => Math.max(width(b), height(b)) - Math.max(width(a), height(a))),
  ];
  let best: Plate[] | null = null;
  for (const order of candidates) {
    const plates = pack(order, reserveTower);
    if (plates && (!best || plates.length < best.length)) best = plates;
  }
  return (
    best?.map(({ placed }) => {
      const center = plateCenter(placed);
      return placed.map(({ part, foot, turn, box }) => ({
        ...part.kind,
        book: part.book,
        quarterTurns: turn,
        x: box.x - center.x - foot.xMin,
        y: box.y - center.y - foot.yMin,
      }));
    }) ?? null
  );
}
