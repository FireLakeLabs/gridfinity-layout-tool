import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { unzipSync } from 'fflate';
import { generateBook } from '@/features/generation/worker/generators/book/bookGenerator';
import { serializeBookMesh } from '@/features/generation/worker/handlers/bookMeshExportHandler';
import { BOOK_U1_BED } from '@/shared/utils/bookBinParams';
import { listBookBodies } from '@/shared/utils/bookBodies';
import { splitBookMesh } from '@/shared/utils/bookMesh';
import { loadDesign } from '../core/design';
import { prepareBookKernel } from '../core/kernel';
import { runCli } from '../core/result';
import { describe } from './describe';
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
      expect(book.closedSizeMm.x).toBeGreaterThan(0);
      expect(book.files[0].triangleCount).toBeGreaterThan(0);
    }
  },
  120_000
);

it('matches the app export for a decorated and filled design', async () => {
  const { examples } = await describe(['book']);
  const input = join(temp, 'decorated.json');
  await writeFile(input, JSON.stringify(examples.full));
  const checked = await validate([input], { draft: true });
  expect(checked.books[0]).toMatchObject({ mesh: { quality: 'draft' } });
  expect(checked.books[0].warnings.every(({ code }) => code === 'toolChangeHeight')).toBe(true);
  const exported = await exportDesign([input], {
    output: join(temp, 'decorated'),
    'no-cache': true,
  });
  const [{ structure }] = (await loadDesign(input)).books;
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
  const { examples } = await describe(['book']);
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

it('writes plated STL and STEP for the minimal design', async () => {
  for (const format of ['stl', 'step']) {
    const result = await exportDesign([minimal], { format, output: join(temp, format) });
    const files = result.books[0].files;
    expect(files).toHaveLength(1);
    expect(files[0].path).toMatch(new RegExp(`\\.${format}$`));
    const data = await readFile(files[0].path);
    if (format === 'stl') {
      expect(files[0].triangleCount).toBeGreaterThan(0);
      expect(data.length).toBe(84 + data.readUInt32LE(80) * 50);
    } else {
      expect(files[0].triangleCount).toBeNull();
      expect(data.toString('ascii', 0, 14)).toBe('ISO-10303-21;\n');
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
  const { full } = (await describe(['book'])).examples;
  await writeFile(
    path,
    JSON.stringify({
      ...full,
      structure: { ...full.structure, bins: [{ ...full.structure.bins[0], y: 3 }] },
    })
  );
  await expect(runCli(() => validate([path], {}))).resolves.toMatchObject({
    exitCode: 1,
    output: { errors: [{ path: '/structure/bins/0' }] },
  });
  const { text } = full.structure;
  await writeFile(
    path,
    JSON.stringify({
      ...full,
      structure: { ...full.structure, text: { ...text, title: { ...text.title, capHeightMm: 1 } } },
    })
  );
  const resolved = await validate([path], { mesh: true });
  expect(resolved.books[0]).toMatchObject({
    warnings: expect.arrayContaining([
      expect.objectContaining({ code: 'capHeight', path: '/structure/text/title' }),
    ]),
  });
  expect(resolved.books[0]).not.toHaveProperty('mesh');
  await expect(runCli(() => exportDesign([path], { output: temp }))).resolves.toMatchObject({
    exitCode: 1,
    output: { errors: [{ path: '/structure/text/title' }] },
  });
}, 120_000);
