import { readFile, writeFile } from 'node:fs/promises';
import {
  BOOK_SVG_MAX_BYTES,
  decodeBookSvg,
  parseBookSvg,
} from '@/features/bin-designer/components/Book/BookJacketEditor/bookSvg';
import { exportBookDesignJSON } from '@/shared/items/book/serializeBookDesign';
import { bookItemStructure } from '@/shared/items/book/descriptor';
import { DEFAULT_BOOK_STRUCTURE, BOOK_TEXT_MAX_LENGTH } from '@/shared/types/book';
import { BOOK_DISPLAY_FONT, illustratedBookCover } from '@/shared/utils/bookIllustratedCover';
import { resolveBookPlan } from '@/shared/utils/bookPlan';
import { BOOK_COLOR_PATTERN } from '@/shared/utils/bookSettings';
import { prepareKernel } from '../core/kernel';
import type { Command } from '../core/args';
import { userError } from '../core/result';
import { inspectBook } from '../components/book/inspect';
import { DEFAULT_BED } from '../core/component';

export const command: Command = {
  usage:
    'gridfinity preset illustrated <picture.svg> --title <title> --color <#rrggbb> --output <design.json> [--subtitle TEXT] [--size CxRxU] [--dark-title]',
  summary:
    'Build a Book box design with heavy cover and spine lettering and an outlined icon panel.',
  positionals: 2,
  options: {
    title: { type: 'string' },
    subtitle: { type: 'string' },
    color: { type: 'string' },
    size: { type: 'string' },
    output: { type: 'string' },
    'dark-title': { type: 'boolean' },
  },
  optionDescriptions: {
    title: 'Cover and spine title.',
    subtitle: 'Second line on the cover.',
    color: 'Cover color as #rrggbb.',
    size: 'Columns x rows x height units. Default 3x4x4.',
    output: 'Path for a new Book box design JSON.',
    'dark-title': 'Use dark lettering for the cover and spine titles.',
  },
  async run([preset, file], options) {
    if (preset !== 'illustrated') userError('Choose the illustrated preset', 'preset');
    const { title, color, output, size = '3x4x4', subtitle = '' } = options;
    if (typeof title !== 'string' || !title.trim() || title.length > BOOK_TEXT_MAX_LENGTH)
      userError('Supply a title within the Book box lettering limit', '--title');
    if (typeof subtitle !== 'string' || subtitle.length > BOOK_TEXT_MAX_LENGTH)
      userError('The subtitle exceeds the Book box lettering limit', '--subtitle');
    if (typeof color !== 'string' || !BOOK_COLOR_PATTERN.test(color))
      userError('Use a hexadecimal cover color such as #297c8e', '--color');
    if (typeof output !== 'string') userError('Supply a destination JSON file', '--output');
    const dimensions = typeof size === 'string' && /^([1-6])x([1-7])x([3-9])$/.exec(size);
    if (!dimensions) userError('Use --size columnsxrowsxheightUnits, such as 3x4x4', '--size');
    const bytes = await readFile(file).catch(() => userError('Could not read the SVG', file));
    if (bytes.length > BOOK_SVG_MAX_BYTES) userError('SVG exceeds the import size limit', file);
    const source = (() => {
      try {
        return decodeBookSvg(bytes);
      } catch {
        return userError('SVG text encoding is invalid', file);
      }
    })();
    const parsed = parseBookSvg(source, true);
    if ('error' in parsed) userError(`SVG import failed: ${parsed.error}`, file);
    const [, columns, rows, heightUnits] = dimensions.map(Number);
    const plan = resolveBookPlan({ ...DEFAULT_BOOK_STRUCTURE, columns, rows, heightUnits });
    const measurer = await prepareKernel([BOOK_DISPLAY_FONT]);
    const style = illustratedBookCover(plan, measurer, {
      title,
      subtitle,
      coverColor: color,
      regions: parsed.regions,
      darkTitle: options['dark-title'] === true,
    });
    const structure = bookItemStructure({ ...plan.structure, ...style });
    const { lettering, report } = await inspectBook(
      { name: title, structure, path: '/structure' },
      DEFAULT_BED
    );
    if (lettering.length)
      userError(lettering.map(({ message, path }) => `${path}: ${message}`).join(' '), file);
    await writeFile(output, exportBookDesignJSON(title, structure), { flag: 'wx' }).catch(() =>
      userError('Cannot create the destination JSON file. Choose a new path.', '--output')
    );
    return {
      file: output,
      vertices: parsed.vertices,
      sourceVertices: parsed.sourceVertices,
      report,
    };
  },
};
