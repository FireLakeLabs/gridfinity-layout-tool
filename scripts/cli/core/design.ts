import { readFile } from 'node:fs/promises';
import { validateBookFile } from '@/shared/items/book/designFile';
import { migrateBook } from '@/shared/items/book/descriptor';
import { BOOK_DESIGN_TYPE } from '@/shared/items/book/serializeBookDesign';
import type { BookItemStructure } from '@/shared/types/book';
import { invalidBookBins } from '@/shared/utils/bookBins';
import { applyBookSeries, bookVolumeOverrides } from '@/shared/utils/bookSeries';
import { UserError, userError } from './result';

export interface ResolvedBookDesign {
  readonly name: string;
  readonly structure: BookItemStructure;
  readonly path: string;
}

export type ResolvedDesign =
  | { readonly kind: 'book'; readonly books: readonly [ResolvedBookDesign] }
  | {
      readonly kind: 'book-series';
      readonly name: string;
      readonly books: readonly ResolvedBookDesign[];
    };

export async function loadDesign(filePath: string): Promise<ResolvedDesign> {
  let source: string;
  try {
    source = await readFile(filePath, 'utf8');
  } catch (error) {
    userError(`Cannot read design: ${error instanceof Error ? error.message : String(error)}`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(source);
  } catch (error) {
    userError(
      `Invalid design JSON: ${error instanceof Error ? error.message : String(error)}`,
      '/'
    );
  }
  const parsed = validateBookFile(raw);
  if ('errors' in parsed) {
    throw new UserError(
      parsed.errors.map(({ path, detail }) => ({
        path,
        message: detail ?? 'Invalid Book box field',
      }))
    );
  }
  const { file } = parsed;
  if (file.type === BOOK_DESIGN_TYPE) {
    const book = { name: file.name, structure: migrateBook(file.structure), path: '/structure' };
    checkBins([book]);
    return { kind: 'book', books: [book] };
  }
  const root = migrateBook(file.books[file.rootIndex].structure);
  const books = file.books.map((entry, index) => ({
    name: entry.name,
    structure:
      index === file.rootIndex
        ? root
        : migrateBook(
            applyBookSeries(
              migrateBook(entry.structure),
              root,
              bookVolumeOverrides(entry.overrides ?? {})
            )
          ),
    path: `/books/${index}/structure`,
  }));
  checkBins(books);
  return { kind: 'book-series', name: file.name, books };
}

function checkBins(books: readonly ResolvedBookDesign[]): void {
  const errors = books.flatMap(({ structure, path }) => {
    const invalid = invalidBookBins(structure);
    return structure.bins.flatMap(({ id }, i) =>
      invalid.has(id)
        ? [
            {
              path: `${path}/bins/${i}`,
              message: 'Bin overlaps another bin or does not fit the book pocket grid',
            },
          ]
        : []
    );
  });
  if (errors.length) throw new UserError(errors);
}
