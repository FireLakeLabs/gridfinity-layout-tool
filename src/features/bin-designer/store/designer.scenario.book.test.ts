import { beforeEach, describe, expect, it } from 'vitest';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { DEFAULT_BOOK_STRUCTURE } from '@/shared/types/book';
import type { BookItemStructure } from '@/shared/types/book';
import { bookGeometryKey } from '@/shared/utils/bookGeometryKey';

function book(): BookItemStructure {
  const { structure } = useDesignerStore.getState();
  if (structure?.kind !== 'book') throw new Error('expected a book structure');
  return structure;
}

describe('DesignerStore - book box', () => {
  beforeEach(() => {
    useDesignerStore.setState(useDesignerStore.getInitialState());
    useDesignerStore.getState().newDesign('book');
  });

  const store = () => useDesignerStore.getState();

  it('starts a new book as the first book, with its cells as the footprint', () => {
    expect(store().itemKind).toBe('book');
    expect(book()).toEqual({ kind: 'book', schemaVersion: 1, ...DEFAULT_BOOK_STRUCTURE });
    expect(store().envelope).toMatchObject({ width: 2, depth: 3 });
    expect(store().designName).toBe('Untitled Book Box');
    expect(store().history.past).toHaveLength(0);
  });

  it('records palette and assignment edits in history without rebuilding the geometry', () => {
    const initial = book();
    const epoch = store().generation.epoch;
    store().updateBook({ colors: { ...initial.colors, 4: '#1e8449' } });
    store().updateBook({ toolheads: { ...initial.toolheads, spine: 4 } });
    expect(book().colors[4]).toBe('#1e8449');
    expect(book().toolheads.spine).toBe(4);
    expect(store().generation.epoch).toBe(epoch);
    store().undo();
    expect(book().toolheads.spine).toBe(initial.toolheads.spine);
  });

  it('edits the book as one undoable step and regenerates', () => {
    const epoch = store().generation.epoch;
    store().updateBook({ columns: 3, heightUnits: 6 });
    expect(book()).toMatchObject({ columns: 3, rows: 3, heightUnits: 6 });
    expect(store().envelope).toMatchObject({ width: 3, depth: 3 });
    expect(store().history.past).toHaveLength(1);
    expect(store().generation.epoch).toBeGreaterThan(epoch);

    store().undo();
    expect(book()).toMatchObject({ columns: 2, rows: 3, heightUnits: 4 });
    expect(store().envelope).toMatchObject({ width: 2, depth: 3 });
    store().redo();
    expect(book()).toMatchObject({ columns: 3, heightUnits: 6 });
    expect(store().envelope).toMatchObject({ width: 3, depth: 3 });
  });

  it('undoes a bin move independently of the shell geometry', () => {
    store().updateBook({
      halfPockets: true,
      binMagnets: true,
      bins: [{ id: 'odd', x: 0, y: 0, width: 0.5, depth: 1, height: 4, label: '', toolhead: 2 }],
    });
    const epoch = store().generation.epoch;
    const source = book().bins[0];
    const key = bookGeometryKey(book());
    store().updateBook({ bins: [{ ...source, x: 0.5 }] });
    expect(store().generation.epoch).toBe(epoch);
    expect(book().bins[0].x).toBe(0.5);
    store().undo();
    expect(book()).toMatchObject({ halfPockets: true, binMagnets: true, bins: [source] });
    expect(bookGeometryKey(book())).toBe(key);
    store().undo();
    expect(book()).toMatchObject({ halfPockets: false, binMagnets: false, bins: [] });
    expect(store().generation.epoch).toBeGreaterThan(epoch);
  });

  it('clamps an edit into the range the mechanism covers', () => {
    store().updateBook({ rows: 40, heightUnits: 1, magnetId: 'none' });
    expect(book()).toMatchObject({ rows: 7, heightUnits: 3, magnetId: '4x3' });
  });

  it('keeps an edit that changes nothing out of the history', () => {
    const epoch = store().generation.epoch;
    store().updateBook({ columns: 2 });
    store().updateBook({ heightUnits: 99 });
    store().updateBook({ heightUnits: 9 });
    expect(store().history.past).toHaveLength(1);
    expect(store().generation.epoch).toBe(epoch + 1);
  });

  it('does nothing to a design that is not a book', () => {
    store().newDesign('bin');
    const before = store().params;
    store().updateBook({ columns: 5 });
    expect(store().params).toBe(before);
    expect(store().structure).toBeNull();
  });
});
