import { spawnSync } from 'node:child_process';
import { mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { sliceCheck } from './index';
import { writeTestProfiles } from './testProfiles';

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
  await writeTestProfiles(directory);
  await writeFile(join(directory, 'book.3mf'), '');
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
  await writeTestProfiles(directory);
  await writeFile(join(directory, 'book.3mf'), '');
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
    userInput: true,
    warnings: ['Check placement'],
  });
  expect((await readdir(directory)).filter((entry) => entry.startsWith('slice-'))).toEqual([]);
});

const targets = [
  {
    slicer: 'snapmaker',
    app: 'io.github.Snapmaker.Snapmaker_Orca',
    profiles: process.env.GRIDFINITY_TEST_SNAPMAKER_PROFILES,
  },
  {
    slicer: 'orca',
    app: 'com.orcaslicer.OrcaSlicer',
    profiles: process.env.GRIDFINITY_TEST_ORCA_PROFILES,
  },
] as const;
const installed = targets.filter(
  ({ app }) => spawnSync('flatpak', ['info', app], { timeout: 5000 }).status === 0
);

it.skipIf(installed.length === 0)(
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
    await writeTestProfiles(directory);

    for (const { slicer, profiles } of installed) {
      const result = await sliceCheck(join(directory, 'book_box_1x1_4u.3mf'), {
        slicer,
        profileDirectory: profiles ?? directory,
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
      const vendor = await sliceCheck(join(directory, 'book_box_1x1_4u.3mf'), {
        slicer,
        profileDirectory: directory,
        printer: 'Snapmaker U1 (0.4 nozzle)',
        outputDirectory: join(directory, 'c$(touch PWN2);dir'),
        timeoutMs: 60_000,
      });
      if (vendor.status === 'not-available' && !process.env.GRIDFINITY_TEST_REQUIRE_U1) continue;
      expect(vendor.status, JSON.stringify(vendor)).toBe('success');
      const colonPath = await sliceCheck(join(directory, 'book_box_1x1_4u.3mf'), {
        slicer,
        profileDirectory: directory,
        outputDirectory: join(directory, 'cache:ro'),
      });
      expect(colonPath).toMatchObject({ status: 'error', userInput: true, path: '--cache-dir' });
    }
  },
  200_000
);
