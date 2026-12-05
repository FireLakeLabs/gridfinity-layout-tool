import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import { strFromU8, unzipSync } from 'fflate';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { BOOK_U1_BED } from '@/shared/utils/bookBinParams';
import { bookBodyName, listBookBodies } from '@/shared/utils/bookBodies';
import { bookGroupMove, DEFAULT_BOOK_VIEW } from '@/shared/utils/bookMoves';
import { planBookPlates } from '@/shared/utils/bookPlates';
import { resolveBookPlan } from '@/shared/utils/bookPlan';
import { loadBookFile } from './components/book';
import { buildBookDesignMesh } from './components/book/mesh';
import { poseBookMesh } from './render';
import { writeTestProfiles } from './slice/testProfiles';

const root = resolve(import.meta.dirname, '../..');
const guide = await readFile(join(import.meta.dirname, 'GUIDE.md'), 'utf8');
const loop = /\x60\x60\x60sh\n([\s\S]*?)\n\x60\x60\x60/.exec(guide)?.[1] ?? '';
const examples = [...guide.matchAll(/```json\n([\s\S]*?)\n```/g)].map(([, json]) => {
  const { name, type } = JSON.parse(json) as { name: string; type: string };
  return { name, json, kind: type === 'gridfinity-bin-design' ? 'bin' : 'book' };
});
let directory: string;
let profiles: string;

beforeAll(async () => {
  expect(loop).toContain('gridfinity slice-check');
  expect(examples.map(({ name }) => name)).toEqual(['Fasteners', 'Seeds', 'Fastener sorter']);
  directory = await mkdtemp(join(tmpdir(), 'gridfinity-main-test-'));
  profiles = join(directory, 'profiles');
  await mkdir(profiles);
  await writeTestProfiles(profiles);
});

afterAll(async () => {
  await rm(directory, { recursive: true, force: true });
});

function run(args: string[], cwd = root) {
  const processResult = spawnSync(
    process.execPath,
    [join(root, 'scripts/cli/gridfinity.mjs'), ...args],
    { cwd, encoding: 'utf8', timeout: 45_000 }
  );
  expect(processResult.error).toBeUndefined();
  return {
    code: processResult.status,
    json: JSON.parse(processResult.stdout) as unknown,
    stderr: processResult.stderr,
  };
}

function decodePng(png: Buffer, colorful = true) {
  expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  expect(png.subarray(24, 26)).toEqual(Buffer.from([8, 2]));
  const chunks: Buffer[] = [];
  for (let at = 8; at < png.length;) {
    const length = png.readUInt32BE(at);
    if (png.toString('ascii', at + 4, at + 8) === 'IDAT') {
      chunks.push(png.subarray(at + 8, at + 8 + length));
    }
    at += length + 12;
  }
  const pixels = inflateSync(Buffer.concat(chunks));
  expect(pixels).toHaveLength((width * 3 + 1) * height);
  let chromaticPixels = 0;
  for (let row = 0; row < height; row++) {
    const start = row * (width * 3 + 1);
    expect(pixels[start]).toBe(0);
    for (let at = start + 1; at <= start + width * 3; at += 3) {
      if (
        Math.max(...pixels.subarray(at, at + 3)) - Math.min(...pixels.subarray(at, at + 3)) >
        15
      ) {
        chromaticPixels++;
      }
    }
  }
  if (colorful) expect(chromaticPixels).toBeGreaterThan(width * height * 0.01);
}

type RenderedDesign = {
  cacheHit: boolean;
  images: { path: string; views: { view: string; pose: string }[] }[];
};
type ExportedDesign = {
  cacheHit: boolean | null;
  files: { path: string; triangleCount: number }[];
};
type RenderResult = {
  ok: true;
  result: { books: RenderedDesign[]; bins: RenderedDesign[] };
};
type ExportResult = {
  ok: true;
  result: { books: ExportedDesign[]; bins: ExportedDesign[] };
};

async function verifyRenderAndExportAssignments(design: string, cache: string, file: string) {
  const [{ structure }] = (await loadBookFile(design)).books;
  const plan = resolveBookPlan(structure);
  const layout = planBookPlates(plan, BOOK_U1_BED);
  const { mesh } = await buildBookDesignMesh(structure, { cacheDir: cache });
  const posed = poseBookMesh(mesh, plan, { pose: 'open' });
  const bodies = listBookBodies(structure);
  const settings = strFromU8(unzipSync(await readFile(file))['Metadata/model_settings.config']);
  const assignments = new Map(
    [
      ...settings.matchAll(
        /<part id="\d+" subtype="normal_part">\s*<metadata key="name" value="([^"]+)"\/>\s*<metadata key="matrix" value="[^"]+"\/>\s*<metadata key="extruder" value="(\d+)"\/>/g
      ),
    ].map(([, name, head]) => [name, Number(head)])
  );
  expect(assignments.size).toBe(bodies.length);
  expect([...assignments.keys()]).toEqual(
    layout.plates[0].placements.flatMap(({ piece }) =>
      bodies.filter((body) => body.piece === piece).map(({ role }) => bookBodyName(role, structure))
    )
  );
  expect(posed.groups).toHaveLength(bodies.length);
  posed.groups.forEach((group, index) => {
    const { role, toolhead, group: rigid } = bodies[index];
    expect(group).toMatchObject({
      name: bookBodyName(role, structure),
      color: structure.colors[toolhead],
      move: bookGroupMove(plan, rigid, DEFAULT_BOOK_VIEW, layout, BOOK_U1_BED),
    });
    expect(assignments.get(group.name)).toBe(toolhead);
  });
}

it.each(examples)(
  'runs the guide loop for $name',
  async ({ name, json, kind }) => {
    const design = join(directory, `${name}.json`);
    const output = join(directory, name);
    const cache = join(directory, `${name}-cache`);
    await writeFile(design, json);
    const executed = spawnSync('bash', ['-c', loop], {
      cwd: root,
      env: {
        ...process.env,
        PATH: [dirname(process.execPath), process.env.PATH].filter(Boolean).join(delimiter),
        DESIGN: design,
        KIND: kind,
        OUT: output,
        PROFILES: profiles,
        SLICER_COMMAND: join(directory, 'missing-slicer'),
        GRIDFINITY_CACHE_DIR: cache,
      },
      encoding: 'utf8',
      timeout: 150_000,
    });
    expect(
      executed.status,
      `${executed.error ?? ''}\n${executed.stderr}\n${await readFile(join(output, 'slice.json'), 'utf8').catch(() => '')}`
    ).toBe(0);
    async function result(file: string): Promise<string> {
      return readFile(join(output, `${file}.json`), 'utf8');
    }
    expect(JSON.parse(await result('describe'))).toMatchObject({ ok: true, result: { kind } });
    expect(JSON.parse(await result('validate'))).toMatchObject({
      ok: true,
      result: { kind },
    });
    const render = JSON.parse(await result('render')) as RenderResult;
    const collection = kind === 'bin' ? 'bins' : 'books';
    const book = render.result[collection][0];
    expect(book.cacheHit).toBe(false);
    expect(book.images).toHaveLength(1);
    expect(book.images[0].views.map(({ view }) => view)).toEqual(
      name === 'Seeds'
        ? ['closed', 'closed:bottom', 'open', 'plate', 'plate']
        : kind === 'bin'
          ? ['bin', 'top', 'bottom']
          : ['closed', 'closed:bottom', 'open', 'plate']
    );
    const sheet = await readFile(book.images[0].path);
    decodePng(sheet, kind === 'book');
    const exported = (JSON.parse(await result('export')) as ExportResult).result[collection][0];
    expect(exported.cacheHit).toBe(kind === 'book' ? true : null);
    expect(exported.files[0].triangleCount).toBeGreaterThan(0);
    expect((await readFile(exported.files[0].path)).subarray(0, 2).toString()).toBe('PK');
    const slice = JSON.parse(await result('slice')) as unknown;
    expect(slice).toMatchObject({ ok: true, result: { available: false, reason: 'slicer' } });

    if (name === 'Seeds') {
      await verifyRenderAndExportAssignments(design, cache, exported.files[0].path);
      expect(
        run(['render', 'Seeds.json', '-o', 'Seeds', '--cache-dir', cache], directory)
      ).toMatchObject({
        code: 0,
        json: { ok: true, result: { books: [{ cacheHit: true }] } },
      });
      expect(await readFile(book.images[0].path)).toEqual(sheet);
      expect(
        run(
          [
            'render',
            design,
            '-o',
            'draft',
            '--draft',
            '--no-contact-sheet',
            '--views',
            'open:top',
            '--size',
            '128x96',
            '--cache-dir',
            cache,
          ],
          directory
        )
      ).toMatchObject({
        code: 0,
        json: {
          ok: true,
          result: {
            books: [
              {
                quality: 'draft',
                cacheHit: false,
                notice: 'Draft - no decoration or bins',
                images: [{ views: [{ view: 'open:top', pose: 'open' }] }],
              },
            ],
          },
        },
      });
      decodePng(await readFile(join(directory, 'draft', 'open--top.png')));
      expect((await readdir(cache)).filter((name) => name.endsWith('.mesh'))).toHaveLength(1);
      expect(
        run([
          'slice-check',
          exported.files[0].path,
          '--profiles',
          profiles,
          '--cache-dir',
          cache,
          '--slicer-command',
          JSON.stringify([join(directory, 'missing-slicer'), '--headless']),
        ])
      ).toMatchObject({
        code: 0,
        json: { ok: true, result: { available: false, reason: 'slicer' } },
      });
    }
  },
  180_000
);

it('reports bad render and slice-check input as JSON user errors', async () => {
  const invalid = join(directory, 'bad.json');
  const out = join(directory, 'bad-output');
  const invalidPlate = join(directory, 'bad.3mf');
  await writeFile(invalid, '{');
  await writeFile(invalidPlate, 'not a ZIP archive');
  for (const [argv, path] of [
    [['render', invalid, '-o', out], '/'],
    [['render', invalid, '-o', out, '--size', '0x200'], '--size'],
    [
      [
        'render',
        join(root, 'docs/schemas/examples/book-design-minimal.json'),
        '-o',
        out,
        '--views',
        'open:sideways',
      ],
      '--views',
    ],
    [['slice-check', invalidPlate], 'input'],
    [['slice-check', invalidPlate, '--slicer', 'unknown'], '--slicer'],
    [['slice-check', invalidPlate, '--slicer-command', '[123]'], '--slicer-command'],
  ] as const) {
    expect(run([...argv])).toMatchObject({ code: 1, json: { ok: false, errors: [{ path }] } });
  }
  expect(await readdir(directory)).not.toContain('bad-output');
}, 30_000);

it('lists registered cameras by component', () => {
  expect(run(['render', '--help'])).toMatchObject({
    code: 0,
    json: {
      ok: true,
      result: {
        views: {
          book: {
            poses: expect.arrayContaining(['closed', 'open', 'plate']),
            cameras: expect.arrayContaining(['three-quarter-back']),
          },
          bin: { poses: ['bin'], cameras: expect.arrayContaining(['three-quarter-front', 'top']) },
        },
      },
    },
    stderr: '',
  });
});

it('validates a bin without reading Node browser storage', () => {
  expect(run(['validate', 'docs/schemas/examples/bin-design-minimal.json'])).toMatchObject({
    code: 0,
    json: { ok: true, result: { kind: 'bin' } },
    stderr: '',
  });
});
