/**
 * Book box — descriptor (schema/defaults/migration/labels), the worker- and
 * UI-safe half of this item kind. No React, no OCCT.
 */
import { z } from 'zod';
import { BOOK_FIT_RANGES, BOOK_MAGNET_SIZES } from '@/shared/constants/bookFit';
import type { ItemTypeDescriptor } from '@/shared/items/registry';
import {
  BOOK_COLUMNS_RANGE,
  BOOK_HEIGHT_UNITS_RANGE,
  BOOK_ROWS_RANGE,
  BOOK_TEXT_ROLES,
  DEFAULT_BOOK_STRUCTURE,
} from '@/shared/types/book';
import type { BookItemStructure, BookStructure } from '@/shared/types/book';
import type { ItemEnvelope } from '@/shared/types/item';
import { bookFileStem } from '@/shared/utils/bookBodies';
import { bookBinsSchema, normalizeBookBins } from '@/shared/utils/bookBinSchema';
import { normalizeBookStructure } from '@/shared/utils/bookPlan';
import {
  BOOK_BODY_ROLES,
  BOOK_COLOR_PATTERN,
  normalizeBookSettings,
} from '@/shared/utils/bookSettings';
import {
  bookJacketSchema,
  bookLetteringSchema,
  bookPlacementSchema,
} from '@/shared/utils/bookJacketSchema';
import { isRecord } from '@/shared/utils/isRecord';

const defaults = DEFAULT_BOOK_STRUCTURE;
const toolheadSchema = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]);
const colorSchema = z.string().regex(BOOK_COLOR_PATTERN);
const textSettingSchema = bookLetteringSchema.extend({ placement: bookPlacementSchema.optional() });

export const bookSchema: z.ZodType<BookItemStructure> = z.object({
  kind: z.literal('book'),
  schemaVersion: z.literal(1),
  columns: z.number().int().min(BOOK_COLUMNS_RANGE.min).max(BOOK_COLUMNS_RANGE.max),
  rows: z.number().int().min(BOOK_ROWS_RANGE.min).max(BOOK_ROWS_RANGE.max),
  heightUnits: z.number().int().min(BOOK_HEIGHT_UNITS_RANGE.min).max(BOOK_HEIGHT_UNITS_RANGE.max),
  magnetId: z
    .string()
    .refine((id) => BOOK_MAGNET_SIZES.some((size) => size.id === id), 'unknown magnet size'),
  closureMagnets: z.boolean().default(true),
  snapLatch: z.boolean().default(false),
  volume: z.string().max(12).default(''),
  fit: z
    .object({
      knuckleGapMm: fitField('knuckleGapMm'),
      pinBoreExtraMm: fitField('pinBoreExtraMm'),
      magnetBoreExtraMm: fitField('magnetBoreExtraMm'),
      lidClearanceMm: fitField('lidClearanceMm'),
      padGapMm: fitField('padGapMm'),
      latchClearanceMm: fitField('latchClearanceMm').default(defaults.fit.latchClearanceMm),
    })
    .default(defaults.fit),
  colors: z
    .object({ 1: colorSchema, 2: colorSchema, 3: colorSchema, 4: colorSchema })
    .default(defaults.colors),
  toolheads: z.record(z.enum(BOOK_BODY_ROLES), toolheadSchema).default(defaults.toolheads),
  text: z.record(z.enum(BOOK_TEXT_ROLES), textSettingSchema).default(defaults.text),
  jacket: bookJacketSchema.default(defaults.jacket),
  halfPockets: z.boolean().default(false),
  binMagnets: z.boolean().default(false),
  bins: bookBinsSchema,
});

function fitField(key: keyof BookStructure['fit']) {
  const { min, max } = BOOK_FIT_RANGES[key];
  return z.number().min(min).max(max);
}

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
    closureMagnets: obj.closureMagnets !== false,
    snapLatch: obj.snapLatch === true,
    volume: typeof obj.volume === 'string' ? obj.volume : '',
    halfPockets: obj.halfPockets === true,
    binMagnets: obj.binMagnets === true,
    bins: normalizeBookBins(obj.bins),
    ...normalizeBookSettings(obj),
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
