import type { IDBPObjectStore } from 'idb';
import type { DesignId } from '@/core/types';
import type { SavedDesign } from '../types';
import type { BookItemStructure } from '@/shared/types/book';
import type { ItemEnvelope } from '@/shared/types/item';
import { bookItemStructure } from '@/shared/items/book/descriptor';
import {
  applyBookSeries,
  sameBookSeriesStyle,
  updateBookOverrides,
} from '@/shared/utils/bookSeries';
import type { BookSeriesField } from '@/shared/utils/bookSeries';
import { isoStampAfter } from '@/shared/utils/editStamp';
import { emit } from '../sync/designerEvents';
import { DESIGNS_STORE, getDb } from './designerDb';

export type SavedBook = SavedDesign & {
  readonly kind: 'book';
  readonly structure: BookItemStructure;
  readonly envelope: ItemEnvelope;
};

function isBook(row: SavedDesign | undefined): row is SavedBook {
  return row?.kind === 'book' && row.structure?.kind === 'book' && Boolean(row.envelope);
}

export function compareShelfOrder(a: SavedBook, b: SavedBook): number {
  return (
    (a.shelfOrder ?? Date.parse(a.createdAt)) - (b.shelfOrder ?? Date.parse(b.createdAt)) ||
    a.id.localeCompare(b.id)
  );
}

export async function listShelfBooks(): Promise<SavedBook[]> {
  const db = await getDb();
  const rows = (await db.getAllFromIndex(DESIGNS_STORE, 'kind', 'book')) as SavedDesign[];
  return rows
    .filter(isBook)
    .map((row) => ({ ...row, thumbnail: null, structure: bookItemStructure(row.structure) }))
    .sort(compareShelfOrder);
}

type BookStore = IDBPObjectStore<
  unknown,
  [typeof DESIGNS_STORE],
  typeof DESIGNS_STORE,
  'readwrite'
>;

async function changeBooks(
  change: (store: BookStore) => Promise<readonly SavedBook[]>
): Promise<readonly SavedBook[]> {
  const db = await getDb();
  const tx = db.transaction(DESIGNS_STORE, 'readwrite');
  try {
    const next = await change(tx.store);
    const changed = next.map((row) => ({
      ...row,
      updatedAt: isoStampAfter(row.updatedAt),
    }));
    await Promise.all(changed.map((row) => tx.store.put(row)));
    await tx.done;
    for (const { id, updatedAt } of changed) emit({ type: 'put', id, updatedAt });
    return changed;
  } catch (error) {
    try {
      tx.abort();
    } catch {
      // IndexedDB may already have aborted the transaction.
    }
    await tx.done.catch(() => undefined);
    throw error;
  }
}

async function readBook(store: BookStore, id: DesignId): Promise<SavedBook> {
  const row = (await store.get(id)) as SavedDesign | undefined;
  if (!isBook(row)) throw new Error('Missing saved book');
  return { ...row, structure: bookItemStructure(row.structure) };
}

async function volumes(store: BookStore, id: DesignId): Promise<SavedBook[]> {
  return ((await store.index('variantOf').getAll(id)) as SavedDesign[]).filter(isBook);
}

export async function nameBookSeries(id: DesignId, name: string): Promise<void> {
  const seriesName = name.trim().slice(0, 80);
  if (!seriesName) return;
  await changeBooks(async (store) => {
    const root = await readBook(store, id);
    if (root.variantOf) throw new Error('A volume cannot become a series');
    return [
      {
        ...root,
        seriesName,
        structure: {
          ...root.structure,
          volume: root.seriesName ? root.structure.volume : root.structure.volume || '1',
        },
      },
    ];
  });
}

export async function addBookToSeries(id: DesignId, seriesId: DesignId): Promise<void> {
  await changeBooks(async (store) => {
    const volume = await readBook(store, id);
    const series = await readBook(store, seriesId);
    if (id === seriesId || volume.seriesName || !series.seriesName || series.variantOf) {
      throw new Error('Invalid book series link');
    }
    const members = [series, ...(await volumes(store, seriesId))];
    let number = 1;
    const used = new Set(
      members.filter((member) => member.id !== id).map(({ structure }) => structure.volume)
    );
    while (used.has(String(number))) number += 1;
    return [
      {
        ...volume,
        variantOf: seriesId,
        parentDesignId: seriesId,
        overrides: { book: {} },
        structure: applyBookSeries(
          {
            ...volume.structure,
            volume:
              volume.structure.volume && !used.has(volume.structure.volume)
                ? volume.structure.volume
                : String(number),
          },
          series.structure,
          {}
        ),
        thumbnailVersion: undefined,
      },
    ];
  });
}

export async function detachBookFromSeries(id: DesignId): Promise<void> {
  await changeBooks(async (store) => {
    const { variantOf: _parent, overrides: _overrides, ...volume } = await readBook(store, id);
    return [volume];
  });
}

export async function moveShelfBook(
  first: DesignId,
  second: DesignId,
  ordered: readonly SavedBook[]
): Promise<void> {
  const order = ordered.map(({ id }) => id);
  const from = order.indexOf(first);
  const to = order.indexOf(second);
  if (from < 0 || to < 0 || from === to) return;
  [order[from], order[to]] = [order[to], order[from]];
  await changeBooks(async (store) => {
    const rows = await Promise.all(order.map((id) => readBook(store, id)));
    return rows.flatMap((row, index) =>
      row.shelfOrder === index ? [] : [{ ...row, shelfOrder: index }]
    );
  });
}

export async function saveSeriesBook(
  id: DesignId,
  structure: BookItemStructure,
  envelope: ItemEnvelope,
  before: BookItemStructure,
  reset?: BookSeriesField
): Promise<SavedBook> {
  const [saved] = await changeBooks(async (store) => {
    const current = await readBook(store, id);
    if (current.variantOf) {
      const parent = (await store.get(current.variantOf)) as SavedDesign | undefined;
      if (isBook(parent)) {
        const series = bookItemStructure(parent.structure);
        const book = updateBookOverrides(current.overrides?.book ?? {}, series, before, structure);
        if (reset) Reflect.deleteProperty(book, reset);
        return [
          {
            ...current,
            envelope,
            structure: applyBookSeries(structure, series, book),
            overrides: { book },
            thumbnailVersion: undefined,
          },
        ];
      }
    }
    const root = { ...current, envelope, structure };
    const children =
      current.seriesName && !sameBookSeriesStyle(current.structure, structure)
        ? await volumes(store, id)
        : [];
    return [
      root,
      ...children.map((volume) => ({
        ...volume,
        structure: applyBookSeries(
          bookItemStructure(volume.structure),
          structure,
          volume.overrides?.book ?? {}
        ),
        thumbnailVersion: undefined,
      })),
    ];
  });
  return saved;
}
