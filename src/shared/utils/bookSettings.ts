import { BOOK_FIT_KEYS, BOOK_FIT_RANGES, BOOK_MAGNET_SIZES } from '@/shared/constants/bookFit';
import type { BookMagnetSize } from '@/shared/constants/bookFit';
import {
  BOOK_COLUMNS_RANGE,
  BOOK_HEIGHT_UNITS_RANGE,
  BOOK_ROWS_RANGE,
  BOOK_SHELL_ROLES,
  BOOK_TEXT_CAP_RANGE,
  BOOK_TEXT_MAX_LENGTH,
  BOOK_TEXT_ROLES,
  BOOK_TOOLHEADS,
  DEFAULT_BOOK_STRUCTURE,
} from '@/shared/types/book';
import type { BookStructure } from '@/shared/types/book';
import { BOOK_FONTS } from '@/shared/types/bookJacket';
import { normalizeBookBins } from './bookBinSchema';
import { bookPlacementSchema, normalizeBookJacket } from './bookJacketSchema';
import { isRecord } from './isRecord';
import { clamp } from './math';

export const BOOK_COLOR_PATTERN = /^#[0-9a-f]{6}$/i;

function recordOf<K extends string | number, V>(
  keys: readonly K[],
  value: (key: K) => V
): Record<K, V> {
  return Object.fromEntries(keys.map((key) => [key, value(key)])) as Record<K, V>;
}

export const BOOK_BODY_ROLES = [...BOOK_SHELL_ROLES, ...BOOK_TEXT_ROLES] as const;

function bounded(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.round(clamp(value, min, max) * 100) / 100
    : fallback;
}

type BookSettings = Pick<BookStructure, 'fit' | 'colors' | 'toolheads' | 'text' | 'jacket'>;

function normalizeBookSettings(raw: Partial<Record<keyof BookSettings, unknown>>): BookSettings {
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

function clampInt(value: number, range: { readonly min: number; readonly max: number }): number {
  if (!Number.isFinite(value)) return range.min;
  return Math.min(range.max, Math.max(range.min, Math.round(value)));
}

export function bookMagnetSize(id: string): BookMagnetSize {
  return BOOK_MAGNET_SIZES.find((size) => size.id === id) ?? BOOK_MAGNET_SIZES[0];
}

export function normalizeBookStructure(
  structure: Partial<Record<keyof BookStructure, unknown>>
): BookStructure {
  const number = (key: 'columns' | 'rows' | 'heightUnits') => {
    const value = structure[key];
    return typeof value === 'number' ? value : DEFAULT_BOOK_STRUCTURE[key];
  };
  return {
    columns: clampInt(number('columns'), BOOK_COLUMNS_RANGE),
    rows: clampInt(number('rows'), BOOK_ROWS_RANGE),
    heightUnits: clampInt(number('heightUnits'), BOOK_HEIGHT_UNITS_RANGE),
    magnetId: bookMagnetSize(
      typeof structure.magnetId === 'string' ? structure.magnetId : DEFAULT_BOOK_STRUCTURE.magnetId
    ).id,
    closureMagnets: structure.closureMagnets !== false,
    snapLatch: structure.snapLatch === true,
    volume: (typeof structure.volume === 'string' ? structure.volume : '')
      .replace(/[\r\n]+/g, ' ')
      .trim()
      .slice(0, 12),
    halfPockets: structure.halfPockets === true,
    binMagnets: structure.binMagnets === true,
    bins: normalizeBookBins(structure.bins),
    ...normalizeBookSettings(structure),
  };
}
