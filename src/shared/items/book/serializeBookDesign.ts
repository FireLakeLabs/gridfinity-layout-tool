import type { BookItemStructure } from '@/shared/types/book';
import type { BookDesignFile, BookSeriesFile } from './designFile';

export const BOOK_FILE_SCHEMA_ID =
  'https://gridfinitylayouttool.com/schema/book-design.schema.json';
export const BOOK_DESIGN_TYPE = 'gridfinity-book-design';
export const BOOK_SERIES_TYPE = 'gridfinity-book-series';

export function exportBookDesignJSON(name: string, structure: BookItemStructure): string {
  const file: BookDesignFile = {
    $schema: BOOK_FILE_SCHEMA_ID,
    type: BOOK_DESIGN_TYPE,
    version: '1.0',
    name,
    structure,
  };
  return JSON.stringify(file, null, 2);
}

export function exportBookSeriesJSON(
  name: string,
  rootIndex: number,
  books: BookSeriesFile['books']
): string {
  const file: BookSeriesFile = {
    $schema: BOOK_FILE_SCHEMA_ID,
    type: BOOK_SERIES_TYPE,
    version: '1.0',
    name,
    rootIndex,
    books,
  };
  return JSON.stringify(file, null, 2);
}
