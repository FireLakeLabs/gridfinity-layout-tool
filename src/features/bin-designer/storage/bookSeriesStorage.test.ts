import { beforeEach, describe, expect, it } from 'vitest';
import { expectOk } from '@/test/testUtils';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { exportBookSeriesJSON } from '@/shared/items/book/serializeBookDesign';
import { validateBookFile } from '@/shared/items/book/designFile';
import { fullBookFixture } from '@/test/fullBookFixture';
import { bookItemStructure } from '@/shared/items/book/descriptor';
import { createDefaultEnvelope } from '@/shared/items/defaultEnvelope';
import type { BookStructure } from '@/shared/types/book';
import { deleteDesign, saveDesign } from './DesignerStorage';
import { closeDesignerDb } from './designerDb';
import {
  addBookToSeries,
  importBookFile,
  listShelfBooks,
  moveShelfBook,
  nameBookSeries,
  saveSeriesBook,
} from './bookSeriesStorage';

const envelope = createDefaultEnvelope(DEFAULT_BIN_PARAMS.featureColors);

async function create(name: string, props: Partial<BookStructure> = {}) {
  return expectOk(
    await saveDesign({
      name,
      kind: 'book',
      structure: bookItemStructure(props),
      envelope,
      thumbnail: null,
      exportFileNameConfig: null,
    })
  );
}

beforeEach(async () => {
  closeDesignerDb();
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase('gridfinity-designer-v1');
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error('Could not clear the design library'));
  });
});

describe('book series in the design library', () => {
  it('imports ordered volumes with fresh IDs and live overrides', async () => {
    const structure = fullBookFixture();
    const rootSource = { name: 'First', structure };
    const volume = {
      name: 'Second',
      structure: { ...structure, volume: '2' },
      overrides: { 'color.1': '#123456', bands: null },
    };
    const parsed = validateBookFile(
      JSON.parse(exportBookSeriesJSON('Atlas', 1, [volume, rootSource]))
    );
    if ('errors' in parsed) throw new Error(JSON.stringify(parsed.errors));
    const root = await importBookFile(parsed.file);
    const ordered = await listShelfBooks();
    expect(ordered.map(({ name }) => name)).toEqual(['Second', 'First']);
    expect(root).toMatchObject({ seriesName: 'Atlas', structure });
    expect(ordered[0]).toMatchObject({
      variantOf: root.id,
      overrides: { book: volume.overrides },
      structure: { volume: '2', colors: { 1: '#123456' }, jacket: { bands: null } },
    });
    await saveSeriesBook(
      root.id,
      { ...root.structure, snapLatch: false },
      envelope,
      root.structure
    );
    expect((await listShelfBooks())[0].structure).toMatchObject({
      snapLatch: false,
      colors: { 1: '#123456' },
    });
  });

  it('inherits shared settings, preserving a volume’s contents, and resets one field', async () => {
    const first = await create('First');
    const second = await create('Second', {
      columns: 3,
      heightUnits: 6,
      bins: [{ id: 'bin', label: 'Bits', x: 0, y: 0, width: 1, depth: 1, height: 4, toolhead: 2 }],
      text: { ...bookItemStructure({}).text, title: { text: 'Bits', capHeightMm: 8 } },
    });
    await nameBookSeries(first.id, 'Workshop');
    await addBookToSeries(second.id, first.id);
    const members = await listShelfBooks();
    const root = members.find(({ id }) => id === first.id);
    const volume = members.find(({ id }) => id === second.id);
    if (!root || !volume) throw new Error('Saved volumes missing');
    expect(root.structure.volume).toBe('1');
    expect(volume.structure).toMatchObject({
      volume: '2',
      columns: 3,
      heightUnits: 6,
      bins: [{ id: 'bin' }],
      text: { title: { text: 'Bits' } },
    });
    await saveSeriesBook(
      volume.id,
      bookItemStructure({
        ...volume.structure,
        colors: {
          ...volume.structure.colors,
          1: '#cccccc',
        },
      }),
      envelope,
      volume.structure
    );
    await saveSeriesBook(
      first.id,
      bookItemStructure({
        ...root.structure,
        colors: {
          ...root.structure.colors,
          1: '#123456',
          2: '#333333',
        },
        snapLatch: true,
      }),
      envelope,
      root.structure
    );
    const inherited = (await listShelfBooks()).find(({ id }) => id === second.id);
    if (!inherited) throw new Error('Saved volume missing');
    expect(inherited.structure).toMatchObject({
      colors: { 1: '#cccccc', 2: '#333333' },
      snapLatch: true,
    });
    expect(inherited.overrides?.book).toEqual({ 'color.1': '#cccccc' });
    const reset = await saveSeriesBook(
      second.id,
      inherited.structure,
      envelope,
      inherited.structure,
      'color.1'
    );
    expect(reset.structure.colors[1]).toBe('#123456');
    expect(reset.overrides?.book).toEqual({});
    expectOk(await deleteDesign(first.id));
    expect(await listShelfBooks()).toMatchObject([
      { id: second.id, structure: { colors: { 1: '#123456' } } },
    ]);
    expect((await listShelfBooks())[0].variantOf).toBeUndefined();
  });

  it('retains shelf order across saves and loads', async () => {
    const first = await create('First');
    const second = await create('Second');
    const books = await listShelfBooks();
    await moveShelfBook(first.id, second.id, books);
    expect((await listShelfBooks()).map(({ id }) => id)).toEqual(
      books.map(({ id }) => id).reverse()
    );
  });
});
