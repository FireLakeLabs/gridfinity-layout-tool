import { z } from 'zod';
import { TEXT_FONT_FAMILIES } from '@/shared/types/bin';
import { BOOK_TEXT_CAP_RANGE, BOOK_TEXT_MAX_LENGTH } from '@/shared/types/book';
import type { TextFontFamily } from '@/shared/types/bin';
import {
  BOOK_ART_MAX_MM,
  BOOK_ART_REGION_LIMIT,
  BOOK_ART_VERTEX_LIMIT,
  BOOK_DECORATION_LIMIT,
  BOOK_FACES,
  BOOK_MARKS,
  EMPTY_BOOK_JACKET,
} from '@/shared/types/bookJacket';

export const BOOK_FONTS: readonly TextFontFamily[] = [
  ...TEXT_FONT_FAMILIES,
  'source-serif',
  'source-serif-italic',
];

export const bookPlacementSchema = z.object({
  face: z.enum(BOOK_FACES),
  x: z.number().min(0).max(100),
  y: z.number().min(0).max(100),
  turn: z.union([z.literal(0), z.literal(90)]),
});

export const bookLetteringSchema = z.object({
  text: z.string().max(BOOK_TEXT_MAX_LENGTH),
  capHeightMm: z.number().min(BOOK_TEXT_CAP_RANGE.min).max(BOOK_TEXT_CAP_RANGE.max),
  font: z.enum(BOOK_FONTS).optional(),
});

const ring = z
  .array(z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }))
  .min(3)
  .max(BOOK_ART_VERTEX_LIMIT);
const item = bookPlacementSchema.extend({
  toolhead: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
});
const art = item
  .extend({
    kind: z.literal('art'),
    sizeMm: z.number().min(1).max(BOOK_ART_MAX_MM),
    regions: z
      .array(
        z.object({
          outer: ring,
          holes: z.array(ring).max(BOOK_ART_REGION_LIMIT),
        })
      )
      .min(1)
      .max(BOOK_ART_REGION_LIMIT),
  })
  .refine(
    (value) =>
      value.regions.reduce(
        (count, region) =>
          count + region.outer.length + region.holes.reduce((n, hole) => n + hole.length, 0),
        0
      ) <= BOOK_ART_VERTEX_LIMIT
  );

export const bookJacketSchema = z.object({
  decorations: z
    .array(
      z.union([
        item.extend({ kind: z.literal('text'), ...bookLetteringSchema.shape }),
        art,
        item.extend({ kind: z.enum(BOOK_MARKS), scale: z.number().min(15).max(100) }),
      ])
    )
    .max(BOOK_DECORATION_LIMIT),
  bands: item.shape.toolhead.nullable(),
  pageTexture: z.boolean(),
});

export function normalizeBookJacket(value: unknown) {
  return bookJacketSchema.safeParse(value).data ?? EMPTY_BOOK_JACKET;
}
