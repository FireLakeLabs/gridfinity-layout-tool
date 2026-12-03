/**
 * Book box — descriptor (schema/defaults/migration/labels), the worker- and
 * UI-safe half of this item kind. No React, no OCCT.
 */
import { z } from 'zod';
import { BOOK_MAGNET_SIZES } from '@/shared/constants/bookFit';
import type { ItemTypeDescriptor } from '@/shared/items/registry';
import {
  BOOK_COLUMNS_RANGE,
  BOOK_HEIGHT_UNITS_RANGE,
  BOOK_ROWS_RANGE,
  DEFAULT_BOOK_STRUCTURE,
} from '@/shared/types/book';
import type { BookItemStructure, BookStructure } from '@/shared/types/book';
import type { ItemEnvelope } from '@/shared/types/item';
import { bookFileStem } from '@/shared/utils/bookBodies';
import { normalizeBookStructure } from '@/shared/utils/bookPlan';
import { isRecord } from '@/shared/utils/isRecord';

export const bookSchema: z.ZodType<BookItemStructure> = z.object({
  kind: z.literal('book'),
  schemaVersion: z.literal(1),
  columns: z.number().int().min(BOOK_COLUMNS_RANGE.min).max(BOOK_COLUMNS_RANGE.max),
  rows: z.number().int().min(BOOK_ROWS_RANGE.min).max(BOOK_ROWS_RANGE.max),
  heightUnits: z.number().int().min(BOOK_HEIGHT_UNITS_RANGE.min).max(BOOK_HEIGHT_UNITS_RANGE.max),
  magnetId: z
    .string()
    .refine((id) => BOOK_MAGNET_SIZES.some((size) => size.id === id), 'unknown magnet size'),
});

export function bookItemStructure(structure: Partial<BookStructure>): BookItemStructure {
  return { kind: 'book', schemaVersion: 1, ...normalizeBookStructure(structure) };
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' ? value : fallback;
}

/** Each field is clamped on its own, so one bad value never costs the rest of the book. */
function migrateBook(raw: unknown): BookItemStructure {
  const obj = isRecord(raw) ? raw : {};
  return bookItemStructure({
    columns: numberOr(obj.columns, DEFAULT_BOOK_STRUCTURE.columns),
    rows: numberOr(obj.rows, DEFAULT_BOOK_STRUCTURE.rows),
    heightUnits: numberOr(obj.heightUnits, DEFAULT_BOOK_STRUCTURE.heightUnits),
    magnetId: typeof obj.magnetId === 'string' ? obj.magnetId : DEFAULT_BOOK_STRUCTURE.magnetId,
  });
}

export const bookDescriptor: ItemTypeDescriptor<BookItemStructure> = {
  kind: 'book',
  schema: bookSchema,
  defaults: () => bookItemStructure(DEFAULT_BOOK_STRUCTURE),
  migrate: (raw: unknown, _envelope: ItemEnvelope) => migrateBook(raw),
  labelKey: 'binDesigner.itemKind.book',
  descriptionKey: 'binDesigner.itemKind.book.description',
  exportFileName: (_envelope, structure) => bookFileStem(structure),
  defaultName: 'Untitled Book Box',
  // A book's cells are its footprint; nothing else about the envelope applies to it.
  syncEnvelope: (structure, envelope) => ({
    ...envelope,
    width: structure.columns,
    depth: structure.rows,
  }),
};
