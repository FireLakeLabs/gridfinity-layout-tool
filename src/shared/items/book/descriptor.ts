import type { ItemTypeDescriptor } from '@/shared/items/registry';
import { DEFAULT_BOOK_STRUCTURE } from '@/shared/types/book';
import type { BookItemStructure, BookStructure } from '@/shared/types/book';
import { bookFileStem } from '@/shared/utils/bookBodies';
import { normalizeBookStructure } from '@/shared/utils/bookSettings';
import { isRecord } from '@/shared/utils/isRecord';
import { bookSchema } from './schema';

export function bookItemStructure(structure: Partial<BookStructure>): BookItemStructure {
  return { kind: 'book', schemaVersion: 1, ...normalizeBookStructure(structure) };
}

export function migrateBook(raw: unknown): BookItemStructure {
  return { kind: 'book', schemaVersion: 1, ...normalizeBookStructure(isRecord(raw) ? raw : {}) };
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
