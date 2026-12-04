import { z } from 'zod';
import { CONSTRAINTS } from '@/core/constants';
import { bookToolheadSchema } from './bookJacketSchema';
import { BOOK_COLUMNS_RANGE, BOOK_HEIGHT_UNITS_RANGE, BOOK_ROWS_RANGE } from '@/shared/types/book';
import type { BookBin } from '@/shared/types/book';

const halfUnit = z.number().multipleOf(0.5);
const maxSlots = BOOK_COLUMNS_RANGE.max * BOOK_ROWS_RANGE.max * 4;
export const bookBinSchema = z.strictObject({
  id: z.string().min(1).max(100),
  x: halfUnit.min(0).max(BOOK_COLUMNS_RANGE.max),
  y: halfUnit.min(0).max(BOOK_ROWS_RANGE.max),
  width: halfUnit.min(0.5).max(BOOK_ROWS_RANGE.max),
  depth: halfUnit.min(0.5).max(BOOK_ROWS_RANGE.max),
  height: z.number().min(CONSTRAINTS.MIN_BIN_HEIGHT).max(BOOK_HEIGHT_UNITS_RANGE.max),
  label: z.string().max(CONSTRAINTS.LABEL_MAX_LENGTH),
  toolhead: bookToolheadSchema,
});

export const bookBinsSchema = z.array(bookBinSchema).max(maxSlots).default([]);

export function normalizeBookBins(raw: unknown): BookBin[] {
  if (!Array.isArray(raw)) return [];
  const ids = new Set<string>();
  return raw.slice(0, maxSlots).flatMap((entry: unknown) => {
    const parsed = bookBinSchema.safeParse(entry);
    if (!parsed.success || ids.has(parsed.data.id)) return [];
    ids.add(parsed.data.id);
    return [parsed.data];
  });
}
