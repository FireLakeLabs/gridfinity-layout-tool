import { z } from 'zod';
import { validBookArtTopology } from '@/shared/utils/bookArt';
import type { BookItemStructure } from '@/shared/types/book';
import type { BookDecoration } from '@/shared/types/bookJacket';
import { BOOK_DESIGN_TYPE, BOOK_SERIES_TYPE } from './serializeBookDesign';
import { bookOverridesSchema, bookSchema } from './schema';

const documentFields = {
  $schema: z.string().optional(),
  version: z.literal('1.0'),
};

const namedBook = {
  name: z.string().min(1),
  structure: bookSchema,
};

export const bookDesignFileSchema = z.strictObject({
  type: z.literal(BOOK_DESIGN_TYPE),
  ...documentFields,
  ...namedBook,
});

export const bookSeriesEntrySchema = z.strictObject({
  ...namedBook,
  overrides: bookOverridesSchema.optional(),
});

export const bookSeriesFileSchema = z.strictObject({
  type: z.literal(BOOK_SERIES_TYPE),
  ...documentFields,
  name: z.string().trim().min(1).max(80),
  rootIndex: z.number().int().nonnegative(),
  books: z.array(bookSeriesEntrySchema).min(1),
});

export const bookFileSchema = z.discriminatedUnion('type', [
  bookDesignFileSchema,
  bookSeriesFileSchema,
]);

export type BookDesignFile = z.output<typeof bookDesignFileSchema>;
export type BookSeriesFile = z.output<typeof bookSeriesFileSchema>;
export type BookFile = BookDesignFile | BookSeriesFile;

interface BookFileError {
  path: string;
  detail?: string;
}

function validateArt(decorations: readonly BookDecoration[], path: string): string[] {
  return decorations.flatMap((decoration, i) =>
    decoration.kind === 'art' && !validBookArtTopology(decoration.regions)
      ? [`${path}/${i}/regions`]
      : []
  );
}

function invalidStructurePaths(structure: BookItemStructure, path: string): string[] {
  const ids = new Set<string>();
  const duplicateIds = structure.bins.flatMap(({ id }, index) => {
    if (ids.has(id)) return [`${path}/bins/${index}/id`];
    ids.add(id);
    return [];
  });
  return [
    ...duplicateIds,
    ...validateArt(structure.jacket.decorations, `${path}/jacket/decorations`),
  ];
}

function invalidFilePaths(file: BookFile): string[] {
  if (file.type === BOOK_DESIGN_TYPE) return invalidStructurePaths(file.structure, '/structure');
  const rootErrors =
    file.rootIndex >= file.books.length
      ? ['/rootIndex']
      : file.books[file.rootIndex].overrides
        ? [`/books/${file.rootIndex}/overrides`]
        : [];
  return [
    ...rootErrors,
    ...file.books.flatMap(({ structure, overrides }, index) => [
      ...invalidStructurePaths(structure, `/books/${index}/structure`),
      ...validateArt(overrides?.decorations ?? [], `/books/${index}/overrides/decorations`),
    ]),
  ];
}

function fieldPath(keys: readonly PropertyKey[]): string {
  return `/${keys.map((key) => String(key).replaceAll('~', '~0').replaceAll('/', '~1')).join('/')}`;
}

export function validateBookFile(raw: unknown): { file: BookFile } | { errors: BookFileError[] } {
  const result = bookFileSchema.safeParse(raw);
  if (!result.success) {
    return {
      errors: result.error.issues.flatMap((issue) => {
        const paths =
          issue.code === 'unrecognized_keys'
            ? issue.keys.map((key) => fieldPath([...issue.path, key]))
            : [fieldPath(issue.path)];
        return paths.map((path) => ({ path, detail: issue.message }));
      }),
    };
  }
  const errors = invalidFilePaths(result.data).map((path) => ({ path }));
  return errors.length ? { errors } : { file: result.data };
}
