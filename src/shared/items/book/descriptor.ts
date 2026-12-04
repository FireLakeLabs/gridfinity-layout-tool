import type { ItemTypeDescriptor } from '@/shared/items/registry';
import { DEFAULT_BOOK_STRUCTURE, LEGACY_BOOK_TOOLHEADS } from '@/shared/types/book';
import type { BookItemStructure, BookStructure } from '@/shared/types/book';
import { bookFileStem } from '@/shared/utils/bookBodies';
import { normalizeBookStructure } from '@/shared/utils/bookSettings';
import { isRecord } from '@/shared/utils/isRecord';
import { bookSchema } from './schema';

export function bookItemStructure(structure: Partial<BookStructure>): BookItemStructure {
  return { kind: 'book', schemaVersion: 1, ...normalizeBookStructure(structure) };
}

export function migrateBook(raw: unknown): BookItemStructure {
  if (!isRecord(raw)) return bookItemStructure({});
  // Before colour assignment, the exporter put every body on the first tool.
  const toolheads = raw.toolheads ?? (raw.kind === 'book' ? LEGACY_BOOK_TOOLHEADS : undefined);
  return { kind: 'book', schemaVersion: 1, ...normalizeBookStructure({ ...raw, toolheads }) };
}

export const bookDescriptor: ItemTypeDescriptor<BookItemStructure> = {
  kind: 'book',
  schema: bookSchema,
  defaults: () => bookItemStructure(DEFAULT_BOOK_STRUCTURE),
  migrate: migrateBook,
  labelKey: 'binDesigner.itemKind.book',
  descriptionKey: 'binDesigner.itemKind.book.description',
  exportFileName: (_envelope, structure) => bookFileStem(structure),
  defaultName: 'Untitled Book Box',
  syncEnvelope: (structure, envelope) => ({
    ...envelope,
    width: structure.columns,
    depth: structure.rows,
  }),
};
