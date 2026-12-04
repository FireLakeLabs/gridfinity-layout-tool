import { spawnSync } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { sliceCheck } from './index';

let directory: string;
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'gridfinity-slice-test-'));
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

it('reports missing profiles without running the slicer', async () => {
  expect(
    await sliceCheck(join(directory, 'book.3mf'), {
      slicer: 'snapmaker',
      command: [process.execPath],
      profileDirectory: directory,
    })
  ).toMatchObject({
    status: 'not-available',
    reason: 'profiles',
    message: expect.stringContaining('machine.json'),
  });
});

it('reports a missing configured executable as unavailable', async () => {
  for (const name of ['machine.json', 'process.json', 'pla.json', 'book.3mf']) {
    await writeFile(join(directory, name), '');
  }
  expect(
    await sliceCheck(join(directory, 'book.3mf'), {
      slicer: 'snapmaker',
      command: [join(directory, 'missing-slicer')],
      profileDirectory: directory,
      outputDirectory: directory,
    })
  ).toMatchObject({
    status: 'not-available',
    reason: 'slicer',
    message: expect.stringContaining('missing-slicer'),
  });
});

it('returns the slicer diagnostic and cleans up its failed run', async () => {
  for (const name of ['machine.json', 'process.json', 'pla.json', 'book.3mf']) {
    await writeFile(join(directory, name), '');
  }
  const fakeSlicer = join(directory, 'slicer.cjs');
  await writeFile(
    fakeSlicer,
    `require('node:fs').writeFileSync('result.json', JSON.stringify({
      return_code: 13,
      error_string: 'Object outside the build area',
      sliced_plates: [{warning_message: 'Check placement'}],
    }));
    process.exitCode = 13;`
  );
  expect(
    await sliceCheck(join(directory, 'book.3mf'), {
      slicer: 'orca',
      command: [process.execPath, fakeSlicer],
      profileDirectory: directory,
      outputDirectory: directory,
    })
  ).toEqual({
    status: 'error',
    message: 'Object outside the build area',
    exitCode: 13,
    warnings: ['Check placement'],
  });
  expect((await readdir(directory)).filter((entry) => entry.startsWith('slice-'))).toEqual([]);
});

const snapmaker = spawnSync(
  'flatpak',
  ['info', '--show-location', 'io.github.Snapmaker.Snapmaker_Orca'],
  {
    encoding: 'utf8',
    timeout: 5000,
  }
);
const orca = spawnSync('flatpak', ['info', 'com.orcaslicer.OrcaSlicer'], { timeout: 5000 });
const orcaProfiles = process.env.GRIDFINITY_TEST_ORCA_PROFILES;

async function snapmakerProfiles(): Promise<void> {
  const root = join(snapmaker.stdout.trim(), 'files/share/Snapmaker_Orca/profiles/Snapmaker');
  for (const [kind, preset, output] of [
    ['machine', 'Snapmaker U1 (0.4 nozzle)', 'machine.json'],
    ['process', '0.20mm Standard @Snapmaker U1 (0.4 nozzle)', 'process.json'],
    ['filament', 'Generic PLA @U1 0.4 nozzle', 'pla.json'],
  ]) {
    const presets: Record<string, unknown>[] = [];
    let name = preset;
    while (name) {
      const path = join(root, kind, name + '.json');
      const data = JSON.parse((await readFile(path, 'utf8')).replace(/^\uFEFF/, '')) as Record<
        string,
        unknown
      >;
      presets.unshift(data);
      name = typeof data.inherits === 'string' ? data.inherits : '';
      if (presets.length > 10) throw new Error(`Preset inheritance cycle: ${preset}`);
    }
    await writeFile(
      join(directory, output),
      JSON.stringify(Object.assign({}, ...presets, { inherits: preset, from: 'system' }))
    );
  }
}

it.skipIf(snapmaker.status !== 0 && (orca.status !== 0 || !orcaProfiles))(
  'slices a real 1×1 Book box with an installed Flatpak slicer',
  async () => {
    const exported = spawnSync(
      'pnpm',
      [
        'exec',
        'tsx',
        '--tsconfig',
        'tsconfig.app.json',
        'scripts/export-book-box.ts',
        directory,
        '1',
        '1',
        '4',
      ],
      { encoding: 'utf8', timeout: 60_000 }
    );
    expect(exported.status, exported.stderr).toBe(0);
    if (snapmaker.status === 0) await snapmakerProfiles();

    const targets: ['snapmaker' | 'orca', string][] = [];
    if (snapmaker.status === 0) targets.push(['snapmaker', directory]);
    if (orca.status === 0 && orcaProfiles) targets.push(['orca', orcaProfiles]);
    for (const [slicer, profileDirectory] of targets) {
      const result = await sliceCheck(join(directory, 'book_box_1x1_4u.3mf'), {
        slicer,
        profileDirectory,
        outputDirectory: directory,
        timeoutMs: 60_000,
      });
      expect(result.status, JSON.stringify(result)).toBe('success');
      if (result.status !== 'success') throw new Error(result.message);
      expect(result.estimatedPrintSeconds).toBeGreaterThan(0);
      expect(result.layerCount).toBeGreaterThan(0);
      expect(result.filament[0]?.grams).toBeGreaterThan(0);
      expect(result.filament[0]?.metres).toBeGreaterThan(0);
      expect(result.toolChanges).toBeGreaterThan(0);
      expect(result.lastToolChangeHeightMm).toBeGreaterThan(0);
      expect(result.supportsGenerated).toBe(false);
      expect((await stat(result.gcodePath)).size).toBeGreaterThan(0);
      if (process.env.GRIDFINITY_TEST_SLICE_TIMINGS) {
        process.stdout.write(`${slicer} ${JSON.stringify(result)}\n`);
      }
    }
  },
  200_000
);
