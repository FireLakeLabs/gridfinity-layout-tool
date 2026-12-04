import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import type { BookBin } from '@/shared/types/book';
import { BOOK_TOOLHEADS } from '@/shared/types/book';
import { BOOK_PLATE_EDGE_MARGIN_MM, BOOK_PLATE_GAP_MM, planBookPlates } from './bookPlates';
import type { BookBedSize, BookPlateLayout } from './bookPlates';
import type { BookPlan } from './bookPlan';

export interface BookBinPlacement {
  readonly bin: BookBin;
  readonly x: number;
  readonly y: number;
  readonly quarterTurns: 0 | 1;
}

interface Shelf {
  readonly y: number;
  readonly depth: number;
  right: number;
}

interface BinPlate {
  readonly placements: readonly BookBinPlacement[];
  readonly sizeMm: BookBedSize;
}

export interface FilledBookPlates {
  readonly shell: BookPlateLayout;
  readonly bins: readonly BinPlate[];
  readonly view: BookPlateLayout;
}

function packBins(plan: BookPlan, bed: BookBedSize, bins: readonly BookBin[]): BinPlate[] {
  const pitch = plan.cellMm / plan.step;
  const gap = BOOK_PLATE_GAP_MM;
  const width = bed.x - 2 * BOOK_PLATE_EDGE_MARGIN_MM;
  const depth = bed.y - 2 * BOOK_PLATE_EDGE_MARGIN_MM;
  const plates: { placements: BookBinPlacement[]; shelves: Shelf[]; top: number }[] = [];
  const items = bins
    .map((bin) => {
      const w = bin.width * pitch - GRIDFINITY_SPEC.TOLERANCE;
      const d = bin.depth * pitch - GRIDFINITY_SPEC.TOLERANCE;
      const quarterTurns = w > width || d > depth ? 1 : 0;
      return { bin, quarterTurns, w: quarterTurns ? d : w, d: quarterTurns ? w : d } as const;
    })
    .sort((a, b) => b.d - a.d || b.w - a.w);

  for (const { bin, quarterTurns, w, d } of items) {
    let plate = plates.find(({ shelves }) =>
      shelves.some((s) => d <= s.depth && s.right + gap + w <= width)
    );
    let shelf = plate?.shelves.find((s) => d <= s.depth && s.right + gap + w <= width);
    let left = 0;
    if (shelf) {
      left = shelf.right + gap;
      shelf.right = left + w;
    } else {
      plate = plates.find(({ top }) => top + gap + d <= depth);
      if (!plate) {
        plate = { placements: [], shelves: [], top: 0 };
        plates.push(plate);
      }
      shelf = { depth: d, right: w, y: plate.shelves.length ? plate.top + gap : 0 };
      plate.shelves.push(shelf);
      plate.top = shelf.y + d;
    }
    plate?.placements.push({ bin, quarterTurns, x: left + w / 2, y: shelf.y + d / 2 });
  }

  return plates.map(({ placements, shelves, top }) => {
    const right = Math.max(...shelves.map((s) => s.right));
    return {
      placements: placements.map((p) => ({ ...p, x: p.x - right / 2, y: p.y - top / 2 })),
      sizeMm: { x: right, y: top },
    };
  });
}

/** Bin plates use one toolhead each, so their full-height walls need no tool swaps. */
export function planFilledBookPlates(plan: BookPlan, bed: BookBedSize): FilledBookPlates {
  const shell = planBookPlates(plan, bed);
  const bins = BOOK_TOOLHEADS.flatMap((tool) =>
    packBins(
      plan,
      bed,
      plan.structure.bins.filter(({ toolhead }) => toolhead === tool)
    )
  );
  const fits =
    shell.fits &&
    bins.every(
      ({ sizeMm }) =>
        sizeMm.x <= bed.x - 2 * BOOK_PLATE_EDGE_MARGIN_MM &&
        sizeMm.y <= bed.y - 2 * BOOK_PLATE_EDGE_MARGIN_MM
    );
  return {
    shell,
    bins,
    view: {
      fits,
      plates: [...shell.plates, ...bins.map(({ sizeMm }) => ({ placements: [], sizeMm }))],
    },
  };
}
