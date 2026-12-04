import { describe, expect, it } from 'vitest';
import {
  exportBookDesignJSON,
  exportBookSeriesJSON,
} from '@/shared/items/book/serializeBookDesign';
import { validateBookFile } from '@/shared/items/book/designFile';
import { applyBookSeries } from '@/shared/utils/bookSeries';
import { fullBookFixture } from '@/test/fullBookFixture';
import { generateBookSchema } from './bookSchema';
import { BOOK_DESIGN_SCHEMA_FILE, createValidators, formatErrors, readSchema } from './loadSchemas';

const { bookDesign } = createValidators();

function roundTrip(json: string) {
  const raw: unknown = JSON.parse(json);
  expect(bookDesign(raw), formatErrors(bookDesign.errors).join('\n')).toBe(true);
  const result = validateBookFile(raw);
  if ('errors' in result) throw new Error(JSON.stringify(result.errors));
  return result.file;
}

describe('book file parity', () => {
  it('publishes the runtime shape and bounds', () => {
    expect(readSchema(BOOK_DESIGN_SCHEMA_FILE)).toEqual(generateBookSchema());
  });

  it('round-trips every design field, including jacket holes, lettering placement, fit and bins', () => {
    const structure = fullBookFixture();
    const file = roundTrip(exportBookDesignJSON('Atlas', structure));
    expect(file).toMatchObject({ name: 'Atlas', structure });
  });

  it('round-trips a series with ordered books, inherited fields and nullable overrides', () => {
    const root = fullBookFixture();
    const overrides = {
      bands: null,
      pageTexture: false,
      'color.2': '#3ad235',
      'tool.author': 3 as const,
      'fit.latchClearanceMm': 0.35,
      decorations: root.jacket.decorations.slice(0, 1),
      titleStyle: { capHeightMm: 16, font: 'source-serif' as const },
      closureMagnets: false,
      snapLatch: true,
    };
    const volume = applyBookSeries({ ...root, volume: 'VIII' }, root, overrides);
    const books = [
      { name: 'VIII', structure: volume, overrides },
      { name: 'VII', structure: root },
    ];
    const file = roundTrip(exportBookSeriesJSON('Atlas', 1, books));
    expect(file).toMatchObject({ name: 'Atlas', rootIndex: 1, books });
  });

  it('reports cross-field validation at the offending path', () => {
    const structure = fullBookFixture();
    expect(
      validateBookFile(JSON.parse(exportBookSeriesJSON('Atlas', 2, [{ name: 'VII', structure }])))
    ).toEqual({ errors: [{ path: '/rootIndex' }] });
    expect(
      validateBookFile(
        JSON.parse(
          exportBookDesignJSON('Atlas', {
            ...structure,
            bins: [...structure.bins, ...structure.bins],
          })
        )
      )
    ).toEqual({ errors: [{ path: '/structure/bins/1/id' }] });
  });

  it('gives a precise field for an unknown or out-of-range parameter', () => {
    const result = validateBookFile({
      ...JSON.parse(exportBookDesignJSON('Atlas', fullBookFixture())),
      structure: { ...fullBookFixture(), rows: 8, 'height/mm': 5 },
    });
    expect(result).toMatchObject({
      errors: [
        { path: '/structure/rows', detail: expect.any(String) },
        { path: '/structure/height~1mm', detail: expect.any(String) },
      ],
    });
  });
});
