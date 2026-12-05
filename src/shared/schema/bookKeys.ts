import type { z } from 'zod';
import type { BookFitProfile } from '@/shared/constants/bookFit';
import { BOOK_STRUCTURE_KEYS, BOOK_TEXT_ROLES, BOOK_TOOLHEADS } from '@/shared/types/book';
import type {
  BookBin,
  BookItemStructure,
  BookStructure,
  BookTextSetting,
} from '@/shared/types/book';
import type {
  BookArtPoint,
  BookArtRegion,
  BookDecoration,
  BookJacket,
  BookPlacement,
} from '@/shared/types/bookJacket';
import type { BookOverrides } from '@/shared/utils/bookSeries';
import { BOOK_BODY_ROLES } from '@/shared/utils/bookSettings';
import type { bookOverridesSchema, bookSchema } from '@/shared/items/book/schema';
import type { BookDesignFile, BookSeriesFile } from '@/shared/items/book/designFile';
import type { Assert, KeysMatch } from './assert';

export const BOOK_ITEM_KEYS = ['kind', 'schemaVersion', ...BOOK_STRUCTURE_KEYS] as const;
export const BOOK_FIT_KEYS = [
  'knuckleGapMm',
  'pinBoreExtraMm',
  'magnetBoreExtraMm',
  'lidClearanceMm',
  'padGapMm',
  'latchClearanceMm',
] as const;
export const BOOK_COLORS_KEYS = BOOK_TOOLHEADS;
export const BOOK_TOOLS_KEYS = BOOK_BODY_ROLES;
export const BOOK_TEXT_KEYS = BOOK_TEXT_ROLES;
export const BOOK_PLACEMENT_KEYS = ['face', 'x', 'y', 'turn'] as const;
export const BOOK_LETTER_STYLE_KEYS = ['capHeightMm', 'font', 'placement'] as const;
export const BOOK_LETTER_KEYS = ['text', ...BOOK_LETTER_STYLE_KEYS] as const;
export const BOOK_BIN_KEYS = [
  'id',
  'x',
  'y',
  'width',
  'depth',
  'height',
  'label',
  'toolhead',
] as const;
export const BOOK_JACKET_KEYS = ['decorations', 'bands', 'pageTexture'] as const;
export const BOOK_ART_POINT_KEYS = ['x', 'y'] as const;
export const BOOK_ART_REGION_KEYS = ['outer', 'holes'] as const;
const decoration = ['kind', 'toolhead', ...BOOK_PLACEMENT_KEYS] as const;
export const BOOK_ART_DECORATION_KEYS = [
  ...decoration,
  'sizeMm',
  'regions',
  'acceptedDetailLoss',
] as const;
export const BOOK_MARK_DECORATION_KEYS = [...decoration, 'scale'] as const;
export const BOOK_PANEL_DECORATION_KEYS = [
  ...decoration,
  'outlineToolhead',
  'widthMm',
  'heightMm',
  'radiusMm',
  'outlineMm',
] as const;
export const BOOK_TEXT_DECORATION_KEYS = [...decoration, 'text', 'capHeightMm', 'font'] as const;
export const BOOK_OVERRIDE_KEYS = [
  ...BOOK_JACKET_KEYS,
  ...BOOK_FIT_KEYS.map((key) => `fit.${key}` as const),
  ...BOOK_COLORS_KEYS.map((key) => `color.${key}` as const),
  ...BOOK_TOOLS_KEYS.map((key) => `tool.${key}` as const),
  'titleStyle',
  'author',
  'spineStyle',
  'magnetId',
  'closureMagnets',
  'snapLatch',
] as const;
const document = ['$schema', 'type', 'version', 'name'] as const;
export const BOOK_DOCUMENT_KEYS = [...document, 'structure'] as const;
export const BOOK_SERIES_KEYS = [...document, 'rootIndex', 'books'] as const;
export const BOOK_SERIES_ENTRY_KEYS = ['name', 'structure', 'overrides'] as const;

export type _Item = Assert<KeysMatch<keyof BookItemStructure, (typeof BOOK_ITEM_KEYS)[number]>>;
export type _Fit = Assert<KeysMatch<keyof BookFitProfile, (typeof BOOK_FIT_KEYS)[number]>>;
export type _Colors = Assert<
  KeysMatch<keyof BookStructure['colors'], (typeof BOOK_COLORS_KEYS)[number]>
>;
export type _Tools = Assert<
  KeysMatch<keyof BookStructure['toolheads'], (typeof BOOK_TOOLS_KEYS)[number]>
>;
export type _Text = Assert<KeysMatch<keyof BookStructure['text'], (typeof BOOK_TEXT_KEYS)[number]>>;
export type _Placement = Assert<
  KeysMatch<keyof BookPlacement, (typeof BOOK_PLACEMENT_KEYS)[number]>
>;
export type _LetterStyle = Assert<
  KeysMatch<Exclude<keyof BookTextSetting, 'text'>, (typeof BOOK_LETTER_STYLE_KEYS)[number]>
>;
export type _Letter = Assert<KeysMatch<keyof BookTextSetting, (typeof BOOK_LETTER_KEYS)[number]>>;
export type _Bin = Assert<KeysMatch<keyof BookBin, (typeof BOOK_BIN_KEYS)[number]>>;
export type _Jacket = Assert<KeysMatch<keyof BookJacket, (typeof BOOK_JACKET_KEYS)[number]>>;
export type _ArtPoint = Assert<KeysMatch<keyof BookArtPoint, (typeof BOOK_ART_POINT_KEYS)[number]>>;
export type _ArtRegion = Assert<
  KeysMatch<keyof BookArtRegion, (typeof BOOK_ART_REGION_KEYS)[number]>
>;
export type _Art = Assert<
  KeysMatch<
    keyof Extract<BookDecoration, { kind: 'art' }>,
    (typeof BOOK_ART_DECORATION_KEYS)[number]
  >
>;
export type _Mark = Assert<
  KeysMatch<
    keyof Exclude<BookDecoration, { kind: 'text' | 'art' | 'panel' }>,
    (typeof BOOK_MARK_DECORATION_KEYS)[number]
  >
>;
export type _PanelDecoration = Assert<
  KeysMatch<
    keyof Extract<BookDecoration, { kind: 'panel' }>,
    (typeof BOOK_PANEL_DECORATION_KEYS)[number]
  >
>;
export type _TextDecoration = Assert<
  KeysMatch<
    keyof Extract<BookDecoration, { kind: 'text' }>,
    (typeof BOOK_TEXT_DECORATION_KEYS)[number]
  >
>;
export type _Overrides = Assert<
  KeysMatch<keyof BookOverrides, (typeof BOOK_OVERRIDE_KEYS)[number]>
>;
export type _Document = Assert<
  KeysMatch<keyof BookDesignFile, (typeof BOOK_DOCUMENT_KEYS)[number]>
>;
export type _Series = Assert<KeysMatch<keyof BookSeriesFile, (typeof BOOK_SERIES_KEYS)[number]>>;
export type _Entry = Assert<
  KeysMatch<keyof BookSeriesFile['books'][number], (typeof BOOK_SERIES_ENTRY_KEYS)[number]>
>;

type Equivalent<A, B> = [A, B] extends [B, A] ? true : false;
export type _BookValues = Assert<Equivalent<z.output<typeof bookSchema>, BookItemStructure>>;
export type _OverrideValues = Assert<
  Equivalent<z.output<typeof bookOverridesSchema>, BookOverrides>
>;

export const BOOK_SCHEMA_MANIFESTS = {
  BookItem: BOOK_ITEM_KEYS,
  BookFit: BOOK_FIT_KEYS,
  BookColors: BOOK_COLORS_KEYS.map(String),
  BookToolheads: BOOK_TOOLS_KEYS,
  BookText: BOOK_TEXT_KEYS,
  BookPlacement: BOOK_PLACEMENT_KEYS,
  BookLetteringStyle: BOOK_LETTER_STYLE_KEYS,
  BookTextSetting: BOOK_LETTER_KEYS,
  BookBin: BOOK_BIN_KEYS,
  BookJacket: BOOK_JACKET_KEYS,
  BookArtPoint: BOOK_ART_POINT_KEYS,
  BookArtRegion: BOOK_ART_REGION_KEYS,
  BookArtDecoration: BOOK_ART_DECORATION_KEYS,
  BookMarkDecoration: BOOK_MARK_DECORATION_KEYS,
  BookPanelDecoration: BOOK_PANEL_DECORATION_KEYS,
  BookTextDecoration: BOOK_TEXT_DECORATION_KEYS,
  BookOverrides: BOOK_OVERRIDE_KEYS,
  BookDesign: BOOK_DOCUMENT_KEYS,
  BookSeries: BOOK_SERIES_KEYS,
  BookSeriesEntry: BOOK_SERIES_ENTRY_KEYS,
};
