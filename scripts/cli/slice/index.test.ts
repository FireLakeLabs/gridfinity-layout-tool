import { spawnSync } from 'node:child_process';
import { mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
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

async function writeTestProfiles(): Promise<void> {
  // A synthetic machine lets the smoke test run with either Flatpak on a fresh install.
  const printer = 'Gridfinity CLI test printer';
  const profiles = {
    'machine.json': {
      name: printer,
      type: 'machine',
      printer_model: printer,
      printer_technology: 'FFF',
      printable_area: ['0x0', '270x0', '270x270', '0x270'],
      printable_height: '270',
      nozzle_diameter: ['0.4'],
      gcode_flavor: 'marlin2',
      layer_change_gcode: 'G92 E0',
    },
    'process.json': {
      name: 'Gridfinity CLI test process',
      type: 'process',
      compatible_printers: [printer],
      layer_height: '0.2',
      enable_support: '0',
    },
    'pla.json': {
      name: 'Gridfinity CLI test PLA',
      type: 'filament',
      compatible_printers: [printer],
      filament_type: ['PLA'],
      filament_diameter: ['1.75'],
      filament_density: ['1.24'],
    },
  };
  for (const [file, profile] of Object.entries(profiles)) {
    await writeFile(join(directory, file), JSON.stringify({ ...profile, from: 'system' }));
  }
}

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
    await writeTestProfiles();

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
    }
  },
  200_000
);
