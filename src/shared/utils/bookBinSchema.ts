import { z } from 'zod/mini';
import { CONSTRAINTS } from '@/core/constants';
import { bookToolheadSchema } from './bookJacketSchema';
import { BOOK_COLUMNS_RANGE, BOOK_HEIGHT_UNITS_RANGE, BOOK_ROWS_RANGE } from '@/shared/types/book';
import type { BookBin } from '@/shared/types/book';

const halfUnit = z.number().check(z.multipleOf(0.5));
const maxSlots = BOOK_COLUMNS_RANGE.max * BOOK_ROWS_RANGE.max * 4;
export const bookBinSchema = z.strictObject({
  id: z.string().check(z.minLength(1), z.maxLength(100)),
  x: halfUnit.check(z.gte(0), z.lte(BOOK_COLUMNS_RANGE.max)),
  y: halfUnit.check(z.gte(0), z.lte(BOOK_ROWS_RANGE.max)),
  width: halfUnit.check(z.gte(0.5), z.lte(BOOK_ROWS_RANGE.max)),
  depth: halfUnit.check(z.gte(0.5), z.lte(BOOK_ROWS_RANGE.max)),
  height: z.number().check(z.gte(CONSTRAINTS.MIN_BIN_HEIGHT), z.lte(BOOK_HEIGHT_UNITS_RANGE.max)),
  label: z.string().check(z.maxLength(CONSTRAINTS.LABEL_MAX_LENGTH)),
  toolhead: bookToolheadSchema,
});

export const bookBinsSchema = z._default(z.array(bookBinSchema).check(z.maxLength(maxSlots)), []);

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
