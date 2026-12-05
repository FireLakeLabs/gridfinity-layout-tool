import { z } from 'zod';
import { BOOK_FILE_SCHEMA_ID } from '@/shared/items/book/serializeBookDesign';
import {
  bookDesignFileSchema,
  bookFileSchema,
  bookSeriesEntrySchema,
  bookSeriesFileSchema,
} from '@/shared/items/book/designFile';
import {
  bookColorsSchema,
  bookFitSchema,
  bookLetteringStyleSchema,
  bookOverridesSchema,
  bookSchema,
  bookTextSchema,
  bookTextSettingSchema,
  bookToolsSchema,
} from '@/shared/items/book/schema';
import { bookBinSchema } from '@/shared/utils/bookBinSchema';
import {
  bookArtDecorationSchema,
  bookArtPointSchema,
  bookArtRegionSchema,
  bookJacketSchema,
  bookLetteringSchema,
  bookToolheadSchema,
  bookMarkDecorationSchema,
  bookPanelDecorationSchema,
  bookPlacementSchema,
  bookTextDecorationSchema,
} from '@/shared/utils/bookJacketSchema';
import { BOOK_FIT_KEYS } from '@/shared/constants/bookFit';
import type { BOOK_SCHEMA_MANIFESTS } from '@/shared/schema/bookKeys';

const definitions = {
  BookDesign: bookDesignFileSchema,
  BookSeries: bookSeriesFileSchema,
  BookSeriesEntry: bookSeriesEntrySchema,
  BookItem: bookSchema,
  BookFit: bookFitSchema,
  BookColors: bookColorsSchema,
  BookToolheads: bookToolsSchema,
  BookText: bookTextSchema,
  BookPlacement: bookPlacementSchema,
  BookLetteringStyle: bookLetteringStyleSchema,
  BookTextSetting: bookTextSettingSchema,
  BookBin: bookBinSchema,
  BookJacket: bookJacketSchema,
  BookArtPoint: bookArtPointSchema,
  BookArtRegion: bookArtRegionSchema,
  BookArtDecoration: bookArtDecorationSchema,
  BookMarkDecoration: bookMarkDecorationSchema,
  BookPanelDecoration: bookPanelDecorationSchema,
  BookTextDecoration: bookTextDecorationSchema,
  BookOverrides: bookOverridesSchema,
} satisfies Record<keyof typeof BOOK_SCHEMA_MANIFESTS, z.core.$ZodType>;

export function generateBookSchema() {
  const metadata = z.registry<{ id?: string; 'x-constant'?: Record<string, string> }>();
  const bounds = (schema: z.core.$ZodType, annotation: Record<string, string>) =>
    metadata.add(schema, { 'x-constant': annotation });
  const range = (schema: z.core.$ZodType, name: string) =>
    bounds(schema, { minimum: `${name}.min`, maximum: `${name}.max` });
  range(bookSchema.shape.columns, 'BOOK_COLUMNS_RANGE');
  range(bookSchema.shape.rows, 'BOOK_ROWS_RANGE');
  range(bookSchema.shape.heightUnits, 'BOOK_HEIGHT_UNITS_RANGE');
  range(bookLetteringSchema.shape.capHeightMm, 'BOOK_TEXT_CAP_RANGE');
  for (const key of BOOK_FIT_KEYS) {
    range(bookFitSchema.shape[key], `BOOK_FIT_RANGES.${key}`);
    range(bookOverridesSchema.shape[`fit.${key}`], `BOOK_FIT_RANGES.${key}`);
  }
  bounds(bookLetteringSchema.shape.text, { maxLength: 'BOOK_TEXT_MAX_LENGTH' });
  bounds(bookToolheadSchema, { enum: 'BOOK_TOOLHEADS' });
  bounds(bookJacketSchema.shape.decorations, { maxItems: 'BOOK_DECORATION_LIMIT' });
  bounds(bookArtDecorationSchema.shape.regions, { maxItems: 'BOOK_ART_REGION_LIMIT' });
  bounds(bookArtDecorationSchema.shape.sizeMm, { maximum: 'BOOK_ART_MAX_MM' });
  bounds(bookBinSchema.shape.label, { maxLength: 'CONSTRAINTS.LABEL_MAX_LENGTH' });
  for (const [id, schema] of Object.entries(definitions)) metadata.add(schema, { id });
  const schema = z.toJSONSchema(bookFileSchema, { io: 'input', metadata });
  // JSON Schema patterns omit the JavaScript RegExp flags.
  for (const property of Object.values(schema.$defs?.BookColors.properties ?? {})) {
    if (typeof property === 'object') property.pattern = '^#[0-9a-fA-F]{6}$';
  }
  return {
    $id: BOOK_FILE_SCHEMA_ID,
    title: 'Gridfinity book box design or series',
    ...schema,
  };
}
