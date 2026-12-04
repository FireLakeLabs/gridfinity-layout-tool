import { CONSTRAINTS, HALF_BIN_SCALE, snapToGrid } from '@/core/constants';
import { binId, categoryId, gridUnits, heightUnits, layerId, mm } from '@/core/types';
import type { Bin, Layout } from '@/core/types';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import type { BookBin, BookStructure } from '@/shared/types/book';
import { BOOK_U1_BED } from './bookBinParams';
import { canPlaceBin } from './validationPlacement';
import { findFirstFit } from './findFirstFit';
import type { FirstFitOptions } from './findFirstFit';

const LAYER = layerId('book');
const CATEGORY = categoryId('book');

type BookGrid = Pick<BookStructure, 'columns' | 'rows' | 'heightUnits' | 'halfPockets' | 'bins'>;

function layoutBin(bin: BookBin): Bin {
  return {
    id: binId(bin.id),
    layerId: LAYER,
    x: gridUnits(bin.x),
    y: gridUnits(bin.y),
    width: gridUnits(bin.width),
    depth: gridUnits(bin.depth),
    height: heightUnits(bin.height),
    label: bin.label,
    notes: '',
    category: CATEGORY,
  };
}

function pocketLayout(book: BookGrid): Layout {
  return {
    version: '1.0',
    name: '',
    drawer: {
      width: gridUnits(book.columns),
      depth: gridUnits(book.rows),
      height: heightUnits(book.heightUnits),
    },
    layers: [{ id: LAYER, name: '', height: heightUnits(CONSTRAINTS.MIN_LAYER_HEIGHT) }],
    categories: [],
    bins: book.bins.map(layoutBin),
    printBedSize: mm(BOOK_U1_BED.x),
    gridUnitMm: mm(GRIDFINITY_SPEC.GRID_SIZE),
    heightUnitMm: mm(GRIDFINITY_SPEC.HEIGHT_UNIT),
  };
}

function onGrid(book: BookGrid, ...units: number[]): boolean {
  return units.every((value) => value === snapToGrid(value, book.halfPockets));
}

function fits(book: BookGrid, bin: BookBin, layout: Layout): boolean {
  return (
    onGrid(book, bin.x, bin.y, bin.width, bin.depth) &&
    bin.width > 0 &&
    bin.depth > 0 &&
    bin.height >= CONSTRAINTS.MIN_BIN_HEIGHT &&
    bin.height <= book.heightUnits &&
    canPlaceBin(layoutBin(bin), LAYER, layout, binId(bin.id)).valid
  );
}

export function canPlaceBookBin(book: BookGrid, bin: BookBin): boolean {
  return fits(book, bin, pocketLayout(book));
}

export function invalidBookBins(book: BookGrid): ReadonlySet<string> {
  const layout = pocketLayout(book);
  return new Set(book.bins.filter((bin) => !fits(book, bin, layout)).map(({ id }) => id));
}

export function firstBookBinFit(
  book: BookGrid,
  bin: BookBin,
  options?: Pick<FirstFitOptions, 'accept' | 'prefilter'>
): BookBin | null {
  if (!onGrid(book, bin.width, bin.depth) || bin.height > book.heightUnits) return null;
  const rect = findFirstFit(
    pocketLayout(book),
    LAYER,
    bin.width,
    bin.depth,
    heightUnits(bin.height),
    { ...options, step: book.halfPockets ? 1 / HALF_BIN_SCALE : 1 }
  );
  return rect && { ...bin, ...rect };
}
