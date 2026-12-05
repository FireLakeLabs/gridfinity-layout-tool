import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { unzipSync } from 'fflate';
import {
  exportBook,
  generateBook,
} from '@/features/generation/worker/generators/book/bookGenerator';
import { serializeBookMesh } from '@/features/generation/worker/handlers/bookMeshExportHandler';
import { BOOK_U1_BED } from '@/shared/utils/bookBinParams';
import { listBookBodies } from '@/shared/utils/bookBodies';
import { splitBookMesh } from '@/shared/utils/bookMesh';
import { loadBookFile } from '../components/book';
import { buildBookDesignMesh } from '../components/book/mesh';
import { prepareBookKernel } from '../components/book/kernel';
import { runCli } from '../core/result';
import { describeBook } from '../components/book/describe';
import { exportDesign } from './export';
import { validate } from './validate';

const exampleDir = 'docs/schemas/examples';
const minimal = join(exampleDir, 'book-design-minimal.json');
const series = join(exampleDir, 'book-series-minimal.json');
let temp: string;

beforeAll(async () => {
  temp = await mkdtemp(join(tmpdir(), 'gridfinity-cli-test-'));
});
afterAll(async () => {
  await rm(temp, { recursive: true, force: true });
});

it.each([minimal, series])(
  'validates and exports the Book box example %s',
  async (path) => {
    const output = join(temp, path === minimal ? 'minimal' : 'series');
    const result = await validate([path], { mesh: true, 'cache-dir': temp });
    const exported = await exportDesign([path], { output, 'cache-dir': temp, bed: '270x270' });
    expect(exported.kind).toBe(result.kind);
    expect(exported.books).toHaveLength(path === minimal ? 1 : 2);
    for (const book of exported.books) {
      expect(book.cacheHit).toBe(true);
      expect(book).toMatchObject({ closedSizeMm: { x: expect.any(Number) } });
      expect(book.files[0].triangleCount).toBeGreaterThan(0);
    }
  },
  120_000
);

it('matches the app export for a decorated and filled design', async () => {
  const { examples } = await describeBook();
  const input = join(temp, 'decorated.json');
  const { full } = examples;
  const first = full.structure.bins[0];
  const second = { ...first, id: 'matching', x: 1 };
  await writeFile(
    input,
    JSON.stringify({ ...full, structure: { ...full.structure, bins: [first, second] } })
  );
  const checked = await validate([input], { draft: true });
  expect(checked.books[0]).toMatchObject({
    mesh: { quality: 'draft' },
    contents: {
      bins: [
        { id: first.id, insideMm: { floor: { width: 39.1, depth: 60.1 }, height: 20.3 } },
        { id: second.id, insideMm: { floor: { width: 39.1, depth: 60.1 }, height: 20.3 } },
      ],
    },
  });
  expect(checked.books[0]).toMatchObject({ warnings: [], notes: [{ code: 'toolChangeHeight' }] });
  const exported = await exportDesign([input], {
    output: join(temp, 'decorated'),
    'no-cache': true,
  });
  const [{ structure }] = (await loadBookFile(input)).books;
  const cacheOptions = { cacheDir: temp };
  const built = await buildBookDesignMesh(structure, cacheOptions);
  expect(built.bins[0].mesh).toBe(built.bins[1].mesh);
  const cached = await buildBookDesignMesh(structure, cacheOptions);
  expect(cached.cacheHit).toBe(true);
  expect(cached.bins[0].mesh).toBe(cached.bins[1].mesh);
  await prepareBookKernel(structure);
  const parts = splitBookMesh(
    generateBook(structure, () => undefined),
    listBookBodies(structure).length
  );
  if (!parts) throw new Error('Missing app preview parts');
  const app = serializeBookMesh({ structure, bed: BOOK_U1_BED, parts });
  const appFiles = unzipSync(new Uint8Array(app.data));
  expect(exported.books[0].files.length).toBeGreaterThan(1);
  for (const file of exported.books[0].files) {
    const actual = unzipSync(await readFile(file.path));
    const expected = unzipSync(appFiles[file.path.split('/').at(-1) ?? '']);
    // ZIP local headers store wall-clock timestamps.
    expect(actual).toEqual(expected);
    expect(file.triangleCount).toBeGreaterThan(0);
  }
}, 120_000);

it('reports invalid fields and a bed that cannot fit a piece as user errors', async () => {
  const path = join(temp, 'invalid.json');
  const { examples } = await describeBook();
  await writeFile(
    path,
    JSON.stringify({ ...examples.full, structure: { ...examples.full.structure, columns: 0 } })
  );
  for (const command of [validate, exportDesign]) {
    await expect(runCli(() => command([path], { output: temp }))).resolves.toMatchObject({
      exitCode: 1,
      output: { ok: false, errors: [{ path: '/structure/columns' }] },
    });
  }
  await expect(runCli(() => validate([minimal], { bed: '10x10' }))).resolves.toMatchObject({
    exitCode: 1,
    output: { ok: false, errors: [{ path: '--bed' }] },
  });
});

it('matches app STL pieces and STEP geometry for an empty book', async () => {
  const [{ structure }] = (await loadBookFile(minimal)).books;
  await prepareBookKernel(structure);
  for (const format of ['stl', 'step'] as const) {
    const result = await exportDesign([minimal], { format, output: join(temp, format) });
    const files = result.books[0].files;
    const app = await exportBook(structure, format);
    const data = new Uint8Array(app.data);
    const expected = format === 'stl' ? unzipSync(data) : { [app.fileName]: data };
    expect(files).toHaveLength(Object.keys(expected).length);
    for (const file of files) {
      const name = file.path.split('/').at(-1) ?? '';
      const actual = await readFile(file.path);
      const reference = Buffer.from(expected[name]);
      if (format === 'stl') expect(actual).toEqual(reference);
      else {
        // OCCT writes a timestamp and process-local counters on each STEP export.
        const digest = (bytes: Buffer) =>
          createHash('sha256')
            .update(
              bytes
                .toString()
                .replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/, '<timestamp>')
                .replace(/(Open CASCADE STEP translator \d+\.\d+ )\d+/g, '$1<session>')
                .replace(/(NEXT_ASSEMBLY_USAGE_OCCURRENCE\(')\d+/g, '$1<occurrence>')
            )
            .digest('hex');
        expect(digest(actual)).toBe(digest(reference));
      }
    }
  }
}, 120_000);

it('reports file, argument, bin placement, and printability errors', async () => {
  const path = join(temp, 'bad.json');
  await expect(runCli(() => validate([path], {}))).resolves.toMatchObject({ exitCode: 1 });
  await writeFile(path, '{');
  await expect(runCli(() => validate([path], {}))).resolves.toMatchObject({
    exitCode: 1,
    output: { errors: [{ path: '/' }] },
  });
  await expect(runCli(() => exportDesign([minimal], {}))).resolves.toMatchObject({
    exitCode: 1,
    output: { errors: [{ path: '--output' }] },
  });
  await expect(
    runCli(() => exportDesign([minimal], { output: temp, format: 'obj' }))
  ).resolves.toMatchObject({
    exitCode: 1,
    output: { errors: [{ path: '--format' }] },
  });
  await expect(
    runCli(() => validate([minimal], { mesh: true, draft: true }))
  ).resolves.toMatchObject({
    exitCode: 1,
    output: { errors: [{ path: '--draft' }] },
  });
  const { full } = (await describeBook()).examples;
  await writeFile(
    path,
    JSON.stringify({
      ...full,
      structure: { ...full.structure, bins: [{ ...full.structure.bins[0], y: 3 }] },
    })
  );
  await expect(runCli(() => validate([path], {}))).resolves.toMatchObject({
    exitCode: 1,
    output: { errors: [{ path: '/structure/bins/0/y' }] },
  });
  const { text } = full.structure;
  await writeFile(
    path,
    JSON.stringify({
      ...full,
      structure: { ...full.structure, text: { ...text, title: { ...text.title, capHeightMm: 1 } } },
    })
  );
  const { output } = await runCli(() => validate([path], { mesh: true }));
  expect(output).toMatchObject({
    ok: false,
    errors: [{ path: '/structure/text/title/capHeightMm' }],
  });
  const resolved = await validate([path], {});
  expect(resolved.books[0]).toMatchObject({
    warnings: expect.arrayContaining([
      expect.objectContaining({
        code: 'capHeight',
        path: '/structure/text/title/capHeightMm',
        message: 'Cap height 1 mm is below the 6 mm minimum by 5.00 mm.',
      }),
    ]),
  });

  await expect(runCli(() => exportDesign([path], { output: temp }))).resolves.toMatchObject({
    exitCode: 1,
    output: { errors: [{ path: '/structure/text/title/capHeightMm' }] },
  });
}, 120_000);

it.each([
  ['half pockets', { x: 0.5 }, false, '/structure/bins/0/x', /x=0\.5.*enable halfPockets/],
  ['height', { height: 6 }, true, '/structure/bins/0/height', /6U tall.*2–4U/],
  ['grid bounds', { x: 2 }, true, '/structure/bins/0/x', /outside the 2x3 pocket grid/],
  ['overlap', {}, true, '/structure/bins/0/x', /overlaps "duplicate-position"/],
] as const)(
  'gives an actionable message for %s',
  async (name, changes, halfPockets, field, message) => {
    const path = join(temp, name + '.json');
    const { full } = (await describeBook()).examples;
    const bin = { ...full.structure.bins[0], ...changes };
    const bins = name === 'overlap' ? [bin, { ...bin, id: 'duplicate-position' }] : [bin];
    await writeFile(
      path,
      JSON.stringify({ ...full, structure: { ...full.structure, halfPockets, bins } })
    );
    await expect(runCli(() => validate([path], {}))).resolves.toMatchObject({
      exitCode: 1,
      output: {
        errors: expect.arrayContaining([
          expect.objectContaining({ path: field, message: expect.stringMatching(message) }),
        ]),
      },
    });
  }
);

it('reports the offending turn and lettering overflow at field level', async () => {
  const path = join(temp, 'turn.json');
  const { full } = (await describeBook()).examples;
  const { text } = full.structure;
  await writeFile(
    path,
    JSON.stringify({
      ...full,
      structure: {
        ...full.structure,
        text: {
          ...text,
          title: { ...text.title, placement: { ...text.title.placement, turn: 180 } },
        },
      },
    })
  );
  await expect(runCli(() => validate([path], {}))).resolves.toMatchObject({
    exitCode: 1,
    output: {
      errors: expect.arrayContaining([
        {
          path: '/structure/text/title/placement/turn',
          message: 'Turn 180 must be 0 or 90 degrees',
        },
      ]),
    },
  });
  await writeFile(
    path,
    JSON.stringify({
      ...full,
      structure: {
        ...full.structure,
        text: {
          ...text,
          title: { text: 'Watercolour Paints Collection', capHeightMm: 24 },
        },
      },
    })
  );
  const checked = await runCli(() => validate([path], { mesh: true }));
  expect(checked).toMatchObject({
    exitCode: 1,
    output: {
      result: {
        books: [
          {
            mesh: { skipped: 'lettering' },
            warnings: expect.arrayContaining([
              expect.objectContaining({
                path: '/structure/text/title/capHeightMm',
                message: expect.stringMatching(/24 mm cap height.*print area by [\d.]+ mm/),
              }),
            ]),
          },
        ],
      },
    },
  });
});

it('retains the dimensions on bed failure and rejects a file used as an output directory', async () => {
  await expect(
    runCli(() => validate([minimal], { bed: '10x10', mesh: true }))
  ).resolves.toMatchObject({
    exitCode: 1,
    output: {
      errors: [
        {
          path: '--bed',
          message: expect.stringMatching(/10\.00x10\.00.*5 mm margin.*base.*spine.*lid.*3 plates/),
        },
      ],
      result: { books: [{ closedSizeMm: expect.any(Object), mesh: { skipped: 'bed fit' } }] },
    },
  });
  const path = join(temp, 'output-file');
  await writeFile(path, 'preserve this');
  await expect(runCli(() => exportDesign([minimal], { output: path }))).resolves.toMatchObject({
    exitCode: 1,
    output: { errors: [{ path: '--output' }] },
  });
  expect(await readFile(path, 'utf8')).toBe('preserve this');
});

it('reports independent schema, placement and lettering issues together', async () => {
  const { full } = (await describeBook()).examples;
  const path = join(temp, 'independent-errors.json');
  await writeFile(
    path,
    JSON.stringify({
      ...full,
      structure: {
        ...full.structure,
        bins: [{ ...full.structure.bins[0], y: 3 }],
        text: { ...full.structure.text, title: { ...full.structure.text.title, capHeightMm: 1 } },
        jacket: {
          ...full.structure.jacket,
          decorations: [{ ...full.structure.jacket.decorations[0], turn: 180 }],
        },
      },
    })
  );
  const result = await runCli(() => validate([path], { mesh: true, bed: '10x10' }));
  expect(result.output).toMatchObject({
    ok: false,
    errors: expect.arrayContaining([
      expect.objectContaining({ path: '/structure/jacket/decorations/0/turn' }),
      expect.objectContaining({ path: '--bed' }),
      expect.objectContaining({ path: '/structure/bins/0/y' }),
      expect.objectContaining({ path: '/structure/text/title/capHeightMm' }),
    ]),
  });
});

it('describes font layout overflow on a spine with no keepouts', async () => {
  const path = join(temp, 'spine.json');
  const { full } = (await describeBook()).examples;
  await writeFile(
    path,
    JSON.stringify({
      ...full,
      structure: {
        ...full.structure,
        heightUnits: 3,
        rows: 4,
        bins: [],
        jacket: undefined,
        text: {
          title: { text: '', capHeightMm: 6 },
          author: { text: '', capHeightMm: 6 },
          spineText: { text: 'R.M.', capHeightMm: 10.5, font: 'source-serif' },
        },
      },
    })
  );
  const checked = await runCli(() => validate([path], { mesh: true }));
  expect(checked).toMatchObject({
    exitCode: 1,
    output: {
      errors: [
        {
          path: '/structure/text/spineText/capHeightMm',
          message: expect.stringContaining('layout spacing'),
        },
      ],
      result: { books: [{ printableFaces: { spine: { keepouts: [] } } }] },
    },
  });
});
it('fails exact validation when a requested glyph is omitted', async () => {
  const path = join(temp, 'missing-glyph.json');
  const { full } = (await describeBook()).examples;
  await writeFile(
    path,
    JSON.stringify({
      ...full,
      structure: {
        ...full.structure,
        bins: [],
        jacket: undefined,
        text: {
          title: { text: 'Watercolours', capHeightMm: 7, font: 'source-serif-italic' },
          author: { text: '', capHeightMm: 6 },
          spineText: { text: '', capHeightMm: 6 },
        },
      },
    })
  );
  const checked = await runCli(() => validate([path], { mesh: true }));
  expect(checked).toMatchObject({
    exitCode: 1,
    output: {
      errors: [
        {
          path: '/structure/text/title/text',
          message: expect.stringMatching(/Glyph "W".*Increase cap height.*upright font.*0\.6 mm/),
        },
      ],
      result: { books: [{ mesh: { skipped: 'lettering' } }] },
    },
  });
});
