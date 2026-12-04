import { z } from 'zod';
import * as mini from 'zod/mini';
import { BOOK_FIT_KEYS, BOOK_FIT_RANGES, BOOK_MAGNET_SIZES } from '@/shared/constants/bookFit';
import {
  BOOK_COLUMNS_RANGE,
  BOOK_HEIGHT_UNITS_RANGE,
  BOOK_ROWS_RANGE,
  BOOK_TEXT_ROLES,
  BOOK_TOOLHEADS,
  DEFAULT_BOOK_STRUCTURE,
  LEGACY_BOOK_TOOLHEADS,
} from '@/shared/types/book';
import type { BookItemStructure } from '@/shared/types/book';
import { bookBinsSchema } from '@/shared/utils/bookBinSchema';
import { BOOK_BODY_ROLES, BOOK_COLOR_PATTERN } from '@/shared/utils/bookSettings';
import {
  bookJacketSchema,
  bookLetteringSchema,
  bookPlacementSchema,
  bookToolheadSchema,
} from '@/shared/utils/bookJacketSchema';

const defaults = DEFAULT_BOOK_STRUCTURE;
const color = z.string().regex(BOOK_COLOR_PATTERN);
const magnet = z.enum(BOOK_MAGNET_SIZES.map(({ id }) => id));
export const bookTextSettingSchema = z.strictObject({
  ...bookLetteringSchema.shape,
  placement: mini.optional(bookPlacementSchema),
});

function fitField(key: keyof BookItemStructure['fit']) {
  const { min, max } = BOOK_FIT_RANGES[key];
  return z.number().min(min).max(max);
}

export const bookFitSchema = z.strictObject({
  knuckleGapMm: fitField('knuckleGapMm'),
  pinBoreExtraMm: fitField('pinBoreExtraMm'),
  magnetBoreExtraMm: fitField('magnetBoreExtraMm'),
  lidClearanceMm: fitField('lidClearanceMm'),
  padGapMm: fitField('padGapMm'),
  latchClearanceMm: fitField('latchClearanceMm').default(defaults.fit.latchClearanceMm),
});

export const bookColorsSchema = z.strictObject({ 1: color, 2: color, 3: color, 4: color });
export const bookToolsSchema = z.strictObject(
  Object.fromEntries(BOOK_BODY_ROLES.map((role) => [role, bookToolheadSchema])) as Record<
    (typeof BOOK_BODY_ROLES)[number],
    typeof bookToolheadSchema
  >
);
export const bookTextSchema = z.strictObject(
  Object.fromEntries(BOOK_TEXT_ROLES.map((role) => [role, bookTextSettingSchema])) as Record<
    (typeof BOOK_TEXT_ROLES)[number],
    typeof bookTextSettingSchema
  >
);

export const bookSchema = z.strictObject({
  kind: z.literal('book'),
  schemaVersion: z.literal(1),
  columns: z.number().int().min(BOOK_COLUMNS_RANGE.min).max(BOOK_COLUMNS_RANGE.max),
  rows: z.number().int().min(BOOK_ROWS_RANGE.min).max(BOOK_ROWS_RANGE.max),
  heightUnits: z.number().int().min(BOOK_HEIGHT_UNITS_RANGE.min).max(BOOK_HEIGHT_UNITS_RANGE.max),
  magnetId: magnet,
  closureMagnets: z.boolean().default(defaults.closureMagnets),
  snapLatch: z.boolean().default(defaults.snapLatch),
  volume: z.string().max(12).default(defaults.volume),
  fit: bookFitSchema.default(defaults.fit),
  colors: bookColorsSchema.default(defaults.colors),
  toolheads: bookToolsSchema.default(LEGACY_BOOK_TOOLHEADS),
  text: bookTextSchema.default(defaults.text),
  jacket: mini._default(bookJacketSchema, defaults.jacket),
  halfPockets: z.boolean().default(defaults.halfPockets),
  binMagnets: z.boolean().default(defaults.binMagnets),
  bins: bookBinsSchema,
});

type Prefixed<P extends string, K extends string | number, V> = Record<`${P}.${K}`, V>;

function prefixed<P extends string, K extends string | number, V extends z.core.$ZodType>(
  prefix: P,
  keys: readonly K[],
  field: (key: K) => V
): Prefixed<P, K, V> {
  return Object.fromEntries(keys.map((key) => [`${prefix}.${key}`, field(key)])) as Prefixed<
    P,
    K,
    V
  >;
}

export const bookLetteringStyleSchema = bookTextSettingSchema.omit({ text: true });
export const bookOverridesSchema = z
  .strictObject({
    ...bookJacketSchema.shape,
    ...prefixed('fit', BOOK_FIT_KEYS, fitField),
    ...prefixed('color', BOOK_TOOLHEADS, () => color),
    ...prefixed('tool', BOOK_BODY_ROLES, () => bookToolheadSchema),
    titleStyle: bookLetteringStyleSchema,
    author: bookTextSettingSchema,
    spineStyle: bookLetteringStyleSchema,
    magnetId: magnet,
    closureMagnets: z.boolean(),
    snapLatch: z.boolean(),
  })
  .partial();
