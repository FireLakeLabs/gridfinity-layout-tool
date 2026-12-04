import { BOOK_FIT_RANGES } from '@/shared/constants/bookFit';
import {
  BOOK_SHELL_ROLES,
  BOOK_TEXT_CAP_RANGE,
  BOOK_TEXT_MAX_LENGTH,
  BOOK_TEXT_ROLES,
  BOOK_TOOLHEADS,
  bookSpineLabel,
  DEFAULT_BOOK_STRUCTURE,
} from '@/shared/types/book';
import type { BookStructure } from '@/shared/types/book';
import { BOOK_FONTS, bookPlacementSchema, normalizeBookJacket } from './bookJacketSchema';
import { listBookBodies } from './bookBodies';
import { isRecord } from './isRecord';
import { clamp } from './math';

export const BOOK_COLOR_PATTERN = /^#[0-9a-f]{6}$/i;

function recordOf<K extends string | number, V>(
  keys: readonly K[],
  value: (key: K) => V
): Record<K, V> {
  return Object.fromEntries(keys.map((key) => [key, value(key)])) as Record<K, V>;
}

export const BOOK_FIT_KEYS = Object.keys(BOOK_FIT_RANGES) as (keyof BookStructure['fit'])[];
export const BOOK_BODY_ROLES = [...BOOK_SHELL_ROLES, ...BOOK_TEXT_ROLES] as const;

function bounded(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.round(clamp(value, min, max) * 100) / 100
    : fallback;
}

type BookSettings = Pick<BookStructure, 'fit' | 'colors' | 'toolheads' | 'text' | 'jacket'>;

export function normalizeBookSettings(
  raw: Partial<Record<keyof BookSettings, unknown>>
): BookSettings {
  const defaults = DEFAULT_BOOK_STRUCTURE;
  const fit = isRecord(raw.fit) ? raw.fit : {};
  const colors = isRecord(raw.colors) ? raw.colors : {};
  const toolheads = isRecord(raw.toolheads) ? raw.toolheads : {};
  const text = isRecord(raw.text) ? raw.text : {};
  return {
    fit: recordOf(BOOK_FIT_KEYS, (key) => {
      const { min, max } = BOOK_FIT_RANGES[key];
      return bounded(fit[key], defaults.fit[key], min, max);
    }),
    colors: recordOf(BOOK_TOOLHEADS, (key) => {
      const color = colors[key];
      return typeof color === 'string' && BOOK_COLOR_PATTERN.test(color)
        ? color.toLowerCase()
        : defaults.colors[key];
    }),
    toolheads: recordOf(BOOK_BODY_ROLES, (key) => {
      const candidate = toolheads[key];
      return BOOK_TOOLHEADS.find((tool) => tool === candidate) ?? defaults.toolheads[key];
    }),
    jacket: normalizeBookJacket(raw.jacket),
    text: recordOf(BOOK_TEXT_ROLES, (key) => {
      const field = text[key];
      if (!isRecord(field)) return defaults.text[key];
      const { min, max } = BOOK_TEXT_CAP_RANGE;
      const font = BOOK_FONTS.find((family) => family === field.font);
      const placement = bookPlacementSchema.safeParse(field.placement).data;
      return {
        ...(font ? { font } : {}),
        ...(placement ? { placement } : {}),
        text:
          typeof field.text === 'string'
            ? field.text.replace(/[\r\n]+/g, ' ').slice(0, BOOK_TEXT_MAX_LENGTH)
            : '',
        capHeightMm: bounded(field.capHeightMm, defaults.text[key].capHeightMm, min, max),
      };
    }),
  };
}

export function bookGeometryKey(book: BookStructure): string {
  return JSON.stringify([
    book.columns,
    book.rows,
    book.heightUnits,
    book.magnetId,
    book.closureMagnets,
    book.snapLatch,
    book.volume,
    book.halfPockets,
    book.binMagnets,
    ...BOOK_FIT_KEYS.map((key) => book.fit[key]),
    ...BOOK_TEXT_ROLES.map((role) => {
      const field = book.text[role];
      const text = role === 'spineText' ? bookSpineLabel(book) : field.text.trim();
      return text ? [text, field.capHeightMm, field.font, field.placement] : null;
    }),
    listBookBodies(book).map(({ role }) => role),
    book.jacket.bands !== null,
    book.jacket.pageTexture,
    book.jacket.decorations.map(({ toolhead: _toolhead, ...geometry }) => geometry),
  ]);
}
