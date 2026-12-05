import { CONSTRAINTS } from '@/core/constants';
import { validateBookFile } from '@/shared/items/book/designFile';
import { isRecord } from '@/shared/utils/isRecord';
import { bookSchema } from '@/shared/items/book/schema';
import { bookBinSchema } from '@/shared/utils/bookBinSchema';
import { bookJacketSchema } from '@/shared/utils/bookJacketSchema';
import { DEFAULT_BOOK_STRUCTURE } from '@/shared/types/book';
import type { CliIssue } from '../../core/result';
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

export function loadBook(raw: unknown, checkPlacement = true): ResolvedDesign {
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
    if (checkPlacement) checkBins([book]);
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
  if (checkPlacement) checkBins(books);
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
  const errors = binIssues(books);
  if (errors.length) throw new UserError(errors);
}

function placementIssues(structure: BookItemStructure) {
  const initial = bookBinPlacementIssues(structure);
  const invalid = initial.filter(({ reason }) => reason !== 'collision');
  if (!invalid.length || invalid.length === initial.length) return initial;
  const invalidIds = new Set(invalid.map(({ bin }) => bin.id));
  const eligible = structure.bins.filter(({ id }) => !invalidIds.has(id));
  const original = new Map(structure.bins.map(({ id }, index) => [id, index]));
  const collisions = bookBinPlacementIssues({ ...structure, bins: eligible }).map((issue) => ({
    ...issue,
    index: original.get(issue.bin.id) ?? issue.index,
  }));
  return [...invalid, ...collisions].sort((a, b) => a.index - b.index);
}

export function binIssues(books: readonly ResolvedBookDesign[]) {
  return books.flatMap(({ structure, path }) =>
    placementIssues(structure).map((issue) => {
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
}

// Salvage only independently valid fields. Keep the original array indices in diagnostics.
export function diagnosticBook(raw: unknown, issues: readonly CliIssue[]) {
  if (!isRecord(raw) || raw.type !== BOOK_DESIGN_TYPE || !isRecord(raw.structure)) return;
  const source = raw.structure;
  const structure = { ...source };
  const binIndices: number[] = [];
  const decorations: number[] = [];
  if (Array.isArray(source.bins)) {
    structure.bins = source.bins.filter((bin: unknown, index) => {
      if (
        !bookBinSchema.safeParse(bin).success ||
        issues.some(({ path }) => path === `/structure/bins/${index}/id`)
      )
        return false;
      binIndices.push(index);
      return true;
    });
  }
  if (isRecord(source.jacket) && Array.isArray(source.jacket.decorations)) {
    structure.jacket = {
      ...source.jacket,
      decorations: source.jacket.decorations.filter((_, index) => {
        if (
          issues.some(
            ({ path }) =>
              path?.startsWith(`/structure/jacket/decorations/${index}/`) ||
              path === `/structure/jacket/decorations/${index}`
          )
        )
          return false;
        decorations.push(index);
        return true;
      }),
    };
    if (!bookJacketSchema.safeParse(structure.jacket).success) return;
  }
  if (isRecord(source.text)) {
    const text = { ...source.text };
    for (const role of ['title', 'author', 'spineText'] as const) {
      if (
        issues.some(
          ({ path }) =>
            path === `/structure/text/${role}` || path?.startsWith(`/structure/text/${role}/`)
        )
      ) {
        text[role] = { ...DEFAULT_BOOK_STRUCTURE.text[role], text: '' };
      }
    }
    structure.text = text;
  }
  const parsed = bookSchema.safeParse(structure);
  if (!parsed.success) return;
  return {
    book: {
      name: typeof raw.name === 'string' ? raw.name : '',
      structure: migrateBook(parsed.data),
      path: '/structure',
    },
    originalPath: (path: string) =>
      path.replace(
        /(\/bins\/|\/decorations\/)(\d+)/,
        (_, list: string, index: string) =>
          `${list}${(list === '/bins/' ? binIndices : decorations)[Number(index)] ?? index}`
      ),
  };
}
