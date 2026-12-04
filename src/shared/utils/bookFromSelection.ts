import { CONSTRAINTS, HALF_BIN_SCALE, isFractional, STAGING_ID } from '@/core/constants';
import { effectiveGridUnitMmY } from '@/core/types';
import type { Bin, Layout } from '@/core/types';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import { BOOK_COLUMNS_RANGE, BOOK_HEIGHT_UNITS_RANGE, BOOK_ROWS_RANGE } from '@/shared/types/book';
import type { BookBin, BookStructure } from '@/shared/types/book';
import { BOOK_U1_BED } from './bookBinParams';
import { firstBookBinFit, invalidBookBins } from './bookBins';
import { resolveBookPlan } from './bookPlan';
import { planBookPlates } from './bookPlates';

type BookGrid = Pick<BookStructure, 'columns' | 'rows' | 'heightUnits' | 'halfPockets' | 'bins'>;

const footprints = Array.from({ length: BOOK_COLUMNS_RANGE.max }, (_, col) =>
  Array.from({ length: BOOK_ROWS_RANGE.max }, (_, row) => ({ columns: col + 1, rows: row + 1 }))
)
  .flat()
  .sort((a, b) => a.columns * a.rows - b.columns * b.rows || a.columns - b.columns);

function retryPlacements(book: BookGrid, ordered: readonly BookBin[]): boolean {
  // Bound the fallback so loose half-grid rectangles cannot tie up the inspector.
  let remaining = 8_000;
  function place(index: number): boolean {
    if (index === ordered.length) return true;
    const bin = ordered[index];
    return (
      firstBookBinFit(book, bin, {
        prefilter: () => --remaining >= 0,
        accept: (rect) => {
          book.bins.push({ ...bin, ...rect });
          if (place(index + 1)) return true;
          book.bins.pop();
          return false;
        },
      }) !== null
    );
  }
  return place(0);
}

export function bookFromSelection(layout: Layout, selection: readonly Bin[]): BookGrid | null {
  const { GRID_SIZE: grid, HEIGHT_UNIT: unit } = GRIDFINITY_SPEC;
  if (
    selection.length === 0 ||
    selection.length > BOOK_COLUMNS_RANGE.max * BOOK_ROWS_RANGE.max * HALF_BIN_SCALE ** 2 ||
    layout.gridUnitMm !== grid ||
    effectiveGridUnitMmY(layout) !== grid ||
    layout.heightUnitMm !== unit
  )
    return null;

  const heightUnits = Math.ceil(
    Math.max(BOOK_HEIGHT_UNITS_RANGE.min, ...selection.map((bin) => bin.height))
  );
  if (heightUnits > BOOK_HEIGHT_UNITS_RANGE.max) return null;
  if (
    selection.some(
      (b) =>
        !Number.isFinite(b.height) ||
        b.height < CONSTRAINTS.MIN_BIN_HEIGHT ||
        ![b.width, b.depth].every((n) => n > 0 && Number.isInteger(n * HALF_BIN_SCALE))
    )
  )
    return null;

  const minX = Math.min(...selection.map(({ x }) => x));
  const minY = Math.min(...selection.map(({ y }) => y));
  const bins: BookBin[] = selection.map((bin) => ({
    id: bin.id,
    x: bin.x - minX,
    y: bin.y - minY,
    width: bin.width,
    depth: bin.depth,
    height: bin.height,
    label: bin.label.slice(0, CONSTRAINTS.LABEL_MAX_LENGTH),
    toolhead: 2,
  }));
  const halfPockets = bins.some((bin) => [bin.x, bin.y, bin.width, bin.depth].some(isFractional));
  const area = bins.reduce((sum, bin) => sum + bin.width * bin.depth, 0);
  const sorted = [...bins].sort((a, b) => b.width * b.depth - a.width * a.depth);
  const preserve = selection.every((bin) => bin.layerId !== STAGING_ID);

  const candidates: BookGrid[] = [];
  for (const { columns, rows } of footprints) {
    if (
      columns * rows < area ||
      sorted.some(
        ({ width, depth }) => (width > columns || depth > rows) && (depth > columns || width > rows)
      )
    )
      continue;
    const book = { columns, rows, heightUnits, halfPockets, bins };
    if (!planBookPlates(resolveBookPlan(book), BOOK_U1_BED).fits) continue;
    if (preserve && invalidBookBins(book).size === 0) return book;

    const packed: BookBin[] = [];
    const grid = { ...book, bins: packed };
    for (const bin of sorted) {
      const placement = firstBookBinFit(grid, bin);
      if (!placement) break;
      packed.push(placement);
    }
    if (packed.length === sorted.length) return grid;
    candidates.push({ ...book, bins: [] });
  }
  return candidates.reverse().find((book) => retryPlacements(book, sorted)) ?? null;
}
