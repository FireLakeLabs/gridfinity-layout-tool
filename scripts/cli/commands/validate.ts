import { BOOK_U1_BED } from '@/shared/utils/bookBinParams';
import { cacheOptions, parseBed } from '../core/args';
import type { Command, CommandOptions } from '../core/args';
import { cacheOptionsFromArgs } from '../core/cache';
import { loadDesign } from '../core/design';
import { inspectBook, requireBed } from '../core/inspect';
import { userError } from '../core/result';

export async function validate([path]: readonly string[], options: CommandOptions) {
  const bed = parseBed(options.bed, BOOK_U1_BED);
  if (options.mesh && options.draft) userError('Choose one mesh quality', '--draft');
  const design = await loadDesign(path);
  const books = [];
  for (const book of design.books) {
    const summary = await inspectBook(book, bed);
    requireBed(summary);
    if ((!options.mesh && !options.draft) || (options.mesh && summary.lettering.length)) {
      books.push(summary.report);
      continue;
    }
    const { buildBookDesignMesh } = await import('../core/mesh');
    const { mesh, quality, cacheHit } = await buildBookDesignMesh(book.structure, {
      ...cacheOptionsFromArgs(options),
      draft: options.draft === true,
    });
    books.push({
      ...summary.report,
      mesh: { quality, cacheHit, triangleCount: mesh.indices.length / 3 },
    });
  }
  return { kind: design.kind, books };
}

export const command: Command = {
  usage:
    'gridfinity validate <design.json> [--bed WxD] [--mesh | --draft] [--cache-dir DIR | --no-cache]',
  summary:
    'Resolve print facts for a 270x270 mm bed by default. --mesh builds and caches exact geometry. --draft checks the shell with the app’s box proxy.',
  positionals: 1,
  options: {
    bed: { type: 'string' },
    mesh: { type: 'boolean' },
    draft: { type: 'boolean' },
    ...cacheOptions,
  },
  run: validate,
};
