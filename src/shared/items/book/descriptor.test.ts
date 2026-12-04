import { describe, expect, it } from 'vitest';
import { createDefaultEnvelope } from '@/shared/items/defaultEnvelope';
import { BOOK_HEIGHT_UNITS_RANGE, DEFAULT_BOOK_STRUCTURE } from '@/shared/types/book';
import type { FeatureColorConfig } from '@/shared/types/bin';
import { bookFileStem } from '@/shared/utils/bookBodies';
import { bookDescriptor, bookItemStructure } from './descriptor';
import { bookSchema } from './schema';

const envelope = createDefaultEnvelope({ enabled: false } as FeatureColorConfig);

describe('bookDescriptor', () => {
  it('starts a new book as the first book, and its defaults pass the schema', () => {
    const structure = bookDescriptor.defaults();
    expect(structure).toEqual({ kind: 'book', schemaVersion: 1, ...DEFAULT_BOOK_STRUCTURE });
    expect(bookSchema.safeParse(structure).success).toBe(true);
    expect(bookDescriptor.defaults()).not.toBe(structure);
  });

  it('rejects a book outside the range the mechanism covers', () => {
    const valid = bookDescriptor.defaults();
    expect(bookSchema.safeParse({ ...valid, columns: 0 }).success).toBe(false);
    expect(bookSchema.safeParse({ ...valid, rows: 2.5 }).success).toBe(false);
    expect(
      bookSchema.safeParse({ ...valid, heightUnits: BOOK_HEIGHT_UNITS_RANGE.min - 1 }).success
    ).toBe(false);
    expect(bookSchema.safeParse({ ...valid, magnetId: '5x5' }).success).toBe(false);
  });

  it('opens a book saved before palettes, lettering, fit and series', () => {
    const old = {
      kind: 'book',
      schemaVersion: 1,
      columns: 1,
      rows: 5,
      heightUnits: 3,
      magnetId: '6x3',
    };
    const saved = bookDescriptor.migrate(old, envelope);
    expect(saved).toEqual({ ...DEFAULT_BOOK_STRUCTURE, ...old, toolheads: saved.toolheads });
    expect(new Set(Object.values(saved.toolheads))).toEqual(new Set([1]));
    expect(bookDescriptor.defaults().toolheads).toMatchObject({ pageBlock: 2, lidPanel: 2 });
    expect(bookSchema.parse(old)).toEqual(saved);
  });

  it('adds latch clearance to a pre-latch fit profile without resetting its tuning', () => {
    const { latchClearanceMm: _omitted, ...oldFit } = DEFAULT_BOOK_STRUCTURE.fit;
    const fit = { ...oldFit, pinBoreExtraMm: 0.25, lidClearanceMm: 0.6 };
    const old = { ...bookDescriptor.defaults(), fit };
    const saved = bookDescriptor.migrate(old, envelope);
    expect(saved.fit).toEqual({
      ...fit,
      latchClearanceMm: DEFAULT_BOOK_STRUCTURE.fit.latchClearanceMm,
    });
    expect(bookSchema.parse(old)).toEqual(saved);
  });

  it('keeps the valid fields of a damaged record and clamps the rest', () => {
    const migrated = bookDescriptor.migrate(
      { kind: 'bin', columns: 3, rows: 99, heightUnits: 'tall', magnetId: 'gone' },
      envelope
    );
    expect(migrated).toEqual({
      ...DEFAULT_BOOK_STRUCTURE,
      kind: 'book',
      schemaVersion: 1,
      columns: 3,
      rows: 7,
      heightUnits: DEFAULT_BOOK_STRUCTURE.heightUnits,
      magnetId: DEFAULT_BOOK_STRUCTURE.magnetId,
    });
    expect(bookSchema.safeParse(migrated).success).toBe(true);
    expect(bookDescriptor.migrate(null, envelope)).toEqual(bookDescriptor.defaults());
  });

  it('round-trips valid new fields and fills only invalid or missing values', () => {
    const migrated = bookDescriptor.migrate(
      {
        kind: 'book',
        schemaVersion: 1,
        fit: { pinBoreExtraMm: 0.31, lidClearanceMm: 99 },
        colors: { 1: '#112233', 2: 'blue', 4: '#112233' },
        toolheads: { pageBlock: 4, spine: 7 },
        text: { title: { text: 'Workshop', capHeightMm: 7 } },
      },
      envelope
    );
    expect(migrated.fit).toMatchObject({ pinBoreExtraMm: 0.31, lidClearanceMm: 0.8 });
    expect(migrated.colors).toMatchObject({
      1: '#112233',
      2: DEFAULT_BOOK_STRUCTURE.colors[2],
      4: '#112233',
    });
    expect(migrated.toolheads).toMatchObject({ pageBlock: 4, spine: 1 });
    expect(migrated.text.title).toEqual({ text: 'Workshop', capHeightMm: 7 });
    expect(bookSchema.parse(migrated)).toEqual(migrated);
  });

  it('retains usable slots when a stored pocket plan contains a damaged bin', () => {
    const bin = {
      id: 'slot',
      x: 0,
      y: 0.5,
      width: 1,
      depth: 0.5,
      height: 3.5,
      toolhead: 3,
      label: 'Bits',
    };
    const migrated = bookDescriptor.migrate(
      {
        ...bookDescriptor.defaults(),
        halfPockets: true,
        binMagnets: true,
        bins: [bin, { ...bin, id: 'invalid', width: 0.3 }, bin],
      },
      envelope
    );
    expect(migrated).toMatchObject({ halfPockets: true, binMagnets: true, bins: [bin] });
    expect(bookSchema.parse(migrated)).toEqual(migrated);
  });

  it('drops fields a book does not have', () => {
    const migrated = bookDescriptor.migrate(
      { ...bookDescriptor.defaults(), bedMm: { x: 1, y: 1 } },
      envelope
    );
    expect(migrated).toEqual(bookDescriptor.defaults());
  });

  it('names the export after the book and sizes the envelope to its cells', () => {
    const structure = bookItemStructure({ columns: 3, rows: 4, heightUnits: 5 });
    expect(bookFileStem(structure)).toBe('book_box_3x4_5u');
    expect(bookDescriptor.exportFileName(envelope, structure)).toBe('book_box_3x4_5u');
    const synced = bookDescriptor.syncEnvelope?.(structure, envelope);
    expect(synced).toEqual({ ...envelope, width: 3, depth: 4 });
  });
});
