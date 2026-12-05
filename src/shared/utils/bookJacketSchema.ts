// Book generation uses these schemas in a separate worker bundle.
import { z } from 'zod/mini';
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

import type { BookArtRegion, BookArtPoint, BookJacket } from '@/shared/types/bookJacket';

export const bookToolheadSchema = z.literal(BOOK_TOOLHEADS);

export const bookPlacementSchema = z.strictObject({
  face: z.enum(BOOK_FACES),
  x: z.number().check(z.gte(0), z.lte(100)),
  y: z.number().check(z.gte(0), z.lte(100)),
  turn: z.union([z.literal(0), z.literal(90)]),
});

export const bookLetteringSchema = z.strictObject({
  text: z.string().check(z.maxLength(BOOK_TEXT_MAX_LENGTH)),
  capHeightMm: z.number().check(z.gte(BOOK_TEXT_CAP_RANGE.min), z.lte(BOOK_TEXT_CAP_RANGE.max)),
  font: z.optional(z.enum(BOOK_FONTS)),
});

export const bookArtPointSchema = z.strictObject({
  x: z.number().check(z.gte(0), z.lte(1)),
  y: z.number().check(z.gte(0), z.lte(1)),
});

const ring = z.array(bookArtPointSchema).check(z.minLength(3), z.maxLength(BOOK_ART_VERTEX_LIMIT));
const item = z.extend(bookPlacementSchema, {
  toolhead: bookToolheadSchema,
});
export const bookArtRegionSchema = z.strictObject({
  outer: ring,
  holes: z.array(ring).check(z.maxLength(BOOK_ART_REGION_LIMIT)),
});

export const bookArtDecorationSchema = z
  .extend(item, {
    kind: z.literal('art'),
    acceptedDetailLoss: z.optional(z.boolean()),
    sizeMm: z.number().check(z.gte(1), z.lte(BOOK_ART_MAX_MM)),
    regions: z.array(bookArtRegionSchema).check(z.minLength(1), z.maxLength(BOOK_ART_REGION_LIMIT)),
  })
  .check(
    z.refine(
      (value) =>
        value.regions.reduce(
          (count, region) =>
            count + region.outer.length + region.holes.reduce((n, hole) => n + hole.length, 0),
          0
        ) <= BOOK_ART_VERTEX_LIMIT,
      { path: ['regions'], message: 'too many artwork vertices' }
    )
  );

export const bookTextDecorationSchema = z.extend(item, {
  kind: z.literal('text'),
  ...bookLetteringSchema.shape,
});
export const bookMarkDecorationSchema = z.extend(item, {
  kind: z.enum(BOOK_MARKS),
  scale: z.number().check(z.gte(15), z.lte(100)),
});

export const bookPanelDecorationSchema = z.extend(item, {
  kind: z.literal('panel'),
  face: z.enum(['frontCover', 'backCover']),
  outlineToolhead: bookToolheadSchema,
  widthMm: z.number().check(z.gte(2), z.lte(BOOK_ART_MAX_MM)),
  heightMm: z.number().check(z.gte(2), z.lte(BOOK_ART_MAX_MM)),
  radiusMm: z.number().check(z.gte(0), z.lte(BOOK_ART_MAX_MM / 2)),
  outlineMm: z.number().check(z.gte(0.6), z.lte(BOOK_ART_MAX_MM / 2)),
});

export const bookJacketSchema = z.strictObject({
  decorations: z
    .array(
      z.discriminatedUnion('kind', [
        bookTextDecorationSchema,
        bookArtDecorationSchema,
        bookMarkDecorationSchema,
        bookPanelDecorationSchema,
      ])
    )
    .check(z.maxLength(BOOK_DECORATION_LIMIT)),
  bands: z.nullable(bookToolheadSchema),
  pageTexture: z.boolean(),
});

function sameRing(a: BookArtPoint[], b: BookArtPoint[]): boolean {
  return a.length === b.length && a.every((point, i) => point.x === b[i].x && point.y === b[i].y);
}

const normalizedArtwork = new WeakMap<object, BookArtRegion[]>();

export function normalizeBookJacket(value: unknown): BookJacket {
  const parsed = bookJacketSchema.safeParse(value);
  if (!parsed.success) return EMPTY_BOOK_JACKET;
  // The schema validates each snapshot; unchanged artwork keeps its identity across jacket edits.
  const original = value as BookJacket;
  return {
    ...parsed.data,
    decorations: parsed.data.decorations.map((item, index) => {
      const source = original.decorations[index];
      if (item.kind !== 'art' || source.kind !== 'art') return item;
      const previous = normalizedArtwork.get(source.regions);
      const unchanged =
        previous?.length === item.regions.length &&
        previous.every((region, i) => {
          const next = item.regions[i];
          return (
            sameRing(region.outer, next.outer) &&
            region.holes.length === next.holes.length &&
            region.holes.every((hole, j) => sameRing(hole, next.holes[j]))
          );
        });
      const regions = unchanged ? previous : item.regions;
      normalizedArtwork.set(source.regions, regions);
      normalizedArtwork.set(regions, regions);
      return { ...item, regions };
    }),
  };
}
