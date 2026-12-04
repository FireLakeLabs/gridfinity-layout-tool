import { CONSTRAINTS } from '@/core/constants';
import { validateBookFile } from '@/shared/items/book/designFile';
import { migrateBook } from '@/shared/items/book/descriptor';
import { BOOK_DESIGN_TYPE } from '@/shared/items/book/serializeBookDesign';
import type { BookItemStructure } from '@/shared/types/book';
import { bookBinPlacementIssues } from '@/shared/utils/bookBins';
import { applyBookSeries, bookVolumeOverrides } from '@/shared/utils/bookSeries';
import { UserError } from '../../core/result';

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

export function loadBook(raw: unknown): ResolvedDesign {
  const parsed = validateBookFile(raw);
  if ('errors' in parsed) {
    throw new UserError(
      parsed.errors.map(({ path, detail }) => {
        const value = valueAt(raw, path);
        return {
          path,
          message: path.endsWith('/turn')
            ? `Turn ${JSON.stringify(valueAt(raw, path))} must be 0 or 90 degrees`
            : `${detail ?? 'Invalid Book box field'} (received ${value === undefined ? 'missing' : JSON.stringify(value)})`,
        };
      })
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

function valueAt(raw: unknown, path: string): unknown {
  return path
    .slice(1)
    .split('/')
    .reduce<unknown>(
      (value, key) =>
        value && typeof value === 'object'
          ? (value as Record<string, unknown>)[key.replaceAll('~1', '/').replaceAll('~0', '~')]
          : undefined,
      raw
    );
}

function checkBins(books: readonly ResolvedBookDesign[]): void {
  const errors = books.flatMap(({ structure, path }) =>
    bookBinPlacementIssues(structure).map((issue) => {
      const { bin, field, reason, index } = issue;
      const footprint = `Bin "${bin.id}" (${bin.width}x${bin.depth} at x=${bin.x}, y=${bin.y})`;
      let message;
      switch (reason) {
        case 'pitch':
          message = `${footprint} has ${field}=${bin[field]}. Use whole units or enable halfPockets for 0.5-unit steps.`;
          break;
        case 'positive':
          message = `${footprint} has ${field}=${bin[field]}. Use a positive footprint.`;
          break;
        case 'height':
        case 'exceeds_height':
          message = `Bin "${bin.id}" is ${bin.height}U tall. Use ${CONSTRAINTS.MIN_BIN_HEIGHT}–${structure.heightUnits}U or increase heightUnits.`;
          break;
        case 'collision': {
          const other =
            'blockingId' in issue && structure.bins.find(({ id }) => id === issue.blockingId);
          message = other
            ? `${footprint} overlaps "${other.id}" (${other.width}x${other.depth} at x=${other.x}, y=${other.y}). Move or resize either bin.`
            : `${footprint} overlaps another bin. Move or resize either bin.`;
          break;
        }
        default: {
          const available =
            field === 'x' ? structure.columns - bin.width : structure.rows - bin.depth;
          const size = field === 'x' ? 'width' : 'depth';
          const limit = field === 'x' ? structure.columns : structure.rows;
          message = `${footprint} extends outside the ${structure.columns}x${structure.rows} pocket grid. ${available >= 0 ? `Set ${field} to 0–${available}.` : `Set ${size} to at most ${limit}.`}`;
          return { path: `${path}/bins/${index}/${available >= 0 ? field : size}`, message };
        }
      }
      return { path: `${path}/bins/${index}/${field}`, message };
    })
  );
  if (errors.length) throw new UserError(errors);
}
