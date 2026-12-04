import { z } from 'zod';
import { BOOK_TEXT_CAP_RANGE, BOOK_TEXT_MAX_LENGTH, BOOK_TOOLHEADS } from '@/shared/types/book';
import {
  BOOK_ART_MAX_MM,
  BOOK_ART_REGION_LIMIT,
  BOOK_ART_VERTEX_LIMIT,
  BOOK_DECORATION_LIMIT,
  BOOK_FACES,
  BOOK_FONTS,
  BOOK_MARKS,
  EMPTY_BOOK_JACKET,
} from '@/shared/types/bookJacket';

export const bookToolheadSchema = z.literal(BOOK_TOOLHEADS);

export const bookPlacementSchema = z.strictObject({
  face: z.enum(BOOK_FACES),
  x: z.number().min(0).max(100),
  y: z.number().min(0).max(100),
  turn: z.union([z.literal(0), z.literal(90)]),
});

export const bookLetteringSchema = z.strictObject({
  text: z.string().max(BOOK_TEXT_MAX_LENGTH),
  capHeightMm: z.number().min(BOOK_TEXT_CAP_RANGE.min).max(BOOK_TEXT_CAP_RANGE.max),
  font: z.enum(BOOK_FONTS).optional(),
});

export const bookArtPointSchema = z.strictObject({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
});

const ring = z.array(bookArtPointSchema).min(3).max(BOOK_ART_VERTEX_LIMIT);
const item = bookPlacementSchema.extend({
  toolhead: bookToolheadSchema,
});
export const bookArtRegionSchema = z.strictObject({
  outer: ring,
  holes: z.array(ring).max(BOOK_ART_REGION_LIMIT),
});

export const bookArtDecorationSchema = item
  .extend({
    kind: z.literal('art'),
    sizeMm: z.number().min(1).max(BOOK_ART_MAX_MM),
    regions: z.array(bookArtRegionSchema).min(1).max(BOOK_ART_REGION_LIMIT),
  })
  .refine(
    (value) =>
      value.regions.reduce(
        (count, region) =>
          count + region.outer.length + region.holes.reduce((n, hole) => n + hole.length, 0),
        0
      ) <= BOOK_ART_VERTEX_LIMIT,
    { path: ['regions'], message: 'too many artwork vertices' }
  );

export const bookTextDecorationSchema = item.extend({
  kind: z.literal('text'),
  ...bookLetteringSchema.shape,
});
export const bookMarkDecorationSchema = item.extend({
  kind: z.enum(BOOK_MARKS),
  scale: z.number().min(15).max(100),
});

export const bookJacketSchema = z.strictObject({
  decorations: z
    .array(
      z.discriminatedUnion('kind', [
        bookTextDecorationSchema,
        bookArtDecorationSchema,
        bookMarkDecorationSchema,
      ])
    )
    .max(BOOK_DECORATION_LIMIT),
  bands: item.shape.toolhead.nullable(),
  pageTexture: z.boolean(),
});

export function normalizeBookJacket(value: unknown) {
  return bookJacketSchema.safeParse(value).data ?? EMPTY_BOOK_JACKET;
}
