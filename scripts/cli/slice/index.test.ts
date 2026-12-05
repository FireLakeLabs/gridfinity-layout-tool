import { spawnSync } from 'node:child_process';
import { mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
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
  await writeFile(
    join(directory, 'book.3mf'),
    zipSync({
      '3D/3dmodel.model': strToU8('<model><build><item objectid="1"/></build></model>'),
    })
  );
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
      const input = join(directory, 'book_box_1x1_4u.3mf');
      const short = await sliceCheck(input, {
        slicer,
        profileDirectory: profiles ?? directory,
        filamentProfiles: ['pla.json'],
        command: [process.execPath],
      });
      expect(short).toMatchObject({
        status: 'error',
        userInput: true,
        path: '--filaments',
        message: expect.stringContaining('Missing filament presets for toolheads'),
      });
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

it('withholds estimates when the slicer drops a toolhead or uses the wrong plate', async () => {
  await writeTestProfiles(directory);
  const input = join(directory, 'two-tools.3mf');
  await writeFile(
    input,
    zipSync({
      '3D/3dmodel.model': strToU8('<model><build><item objectid="1"/></build></model>'),
      'Metadata/model_settings.config': strToU8(`<config><object id="1">
      <part id="2"><metadata key="extruder" value="1"/></part>
      <part id="3"><metadata key="extruder" value="3"/></part>
      </object></config>`),
    })
  );
  const slicer = join(directory, 'slicer.cjs');
  const gcode = `T0
; estimated printing time (normal mode) = 2m
; total layer number = 4
; total filament change = 0
; filament used [g] = 4.0
; CONFIG_BLOCK_START
; printer_model = Gridfinity CLI test printer
; printer_settings_id = Gridfinity CLI test printer
; print_settings_id = Gridfinity CLI test process
; layer_height = 0.2
; gcode_flavor = marlin2
; nozzle_diameter = 0.4
; printable_area = 0x0,270x0,270x270,0x270
; printable_height = 270
; filament_type = PLA;PLA;PLA;PLA
; filament_settings_id = Gridfinity CLI test PLA;Gridfinity CLI test PLA;Gridfinity CLI test PLA;Gridfinity CLI test PLA
; CONFIG_BLOCK_END
`;
  await writeFile(
    slicer,
    `const fs = require('node:fs');
    fs.writeFileSync('plate_1.gcode', ${JSON.stringify(gcode)});
    fs.writeFileSync('result.json', '{"return_code":0,"sliced_plates":[{"id":2}]}');`
  );
  const result = await sliceCheck(input, {
    slicer: 'orca',
    command: [process.execPath, slicer],
    profileDirectory: directory,
    outputDirectory: directory,
  });
  expect(result).toEqual({
    status: 'unreliable',
    message: expect.any(String),
    mismatches: [
      'No verified extrusion on toolheads 3',
      'Only 0 tool changes for 2 assigned toolheads',
      'Sliced plate IDs 2, expected plate 1',
    ],
  });
});

it.each([
  [
    'The plate has nothing to slice: it is empty, or no object is fully inside the print volume.',
    '',
    undefined,
    /nothing to slice/,
  ],
  [
    'The selected printer is not compatible with the process preset in the 3mf.',
    '',
    '--profiles',
    /compatible with the process/,
  ],
  [
    'G-code conflicts detected after slicing.',
    'gcode path conflicts found between WipeTower and Book spine',
    'input',
    /purge tower collision.*--profiles/,
  ],
])('classifies slicer failure %s as a user error', async (message, diagnostic, path, advice) => {
  await writeTestProfiles(directory);
  const input = join(directory, 'book.3mf');
  await writeFile(
    input,
    zipSync({
      '3D/3dmodel.model': strToU8('<model><build><item objectid="1"/></build></model>'),
    })
  );
  const fakeSlicer = join(directory, 'slicer.cjs');
  await writeFile(
    fakeSlicer,
    `
    require('node:fs').writeFileSync('result.json', JSON.stringify({
      return_code: -101, error_string: ${JSON.stringify(message)}
    }));
    process.stderr.write(${JSON.stringify(diagnostic)});
    process.exitCode = 1;`
  );
  const result = await sliceCheck(input, {
    slicer: 'orca',
    command: [process.execPath, fakeSlicer],
    profileDirectory: directory,
    outputDirectory: directory,
  });
  expect(result).toMatchObject({ status: 'error', userInput: true, message: advice });
  if (path) expect(result).toHaveProperty('path', path);
});

it('includes actionable tower clearance advice in a verified successful slice', async () => {
  await writeTestProfiles(directory);
  const input = join(directory, 'book.3mf');
  await writeFile(
    input,
    zipSync({
      '3D/3dmodel.model': strToU8('<model><build><item objectid="1"/></build></model>'),
    })
  );
  const gcode = `T0
; estimated printing time (normal mode) = 2m
; total layer number = 4
; total filament change = 0
; filament used [g] = 4.0
; CONFIG_BLOCK_START
; printer_model = Gridfinity CLI test printer
; printer_settings_id = Gridfinity CLI test printer
; print_settings_id = Gridfinity CLI test process
; layer_height = 0.2
; gcode_flavor = marlin2
; nozzle_diameter = 0.4
; printable_area = 0x0,270x0,270x270,0x270
; printable_height = 270
; filament_type = PLA
; filament_settings_id = Gridfinity CLI test PLA
; CONFIG_BLOCK_END
`;
  const fakeSlicer = join(directory, 'slicer.cjs');
  await writeFile(
    fakeSlicer,
    `
    require('node:fs').writeFileSync('plate_1.gcode', ${JSON.stringify(gcode)});
    process.stderr.write('Slicer diagnostic');
    process.stdout.write('Prime Tower is too close to others.');
  `
  );
  const result = await sliceCheck(input, {
    slicer: 'orca',
    command: [process.execPath, fakeSlicer],
    profileDirectory: directory,
    outputDirectory: directory,
    filamentProfiles: ['pla.json'],
  });
  expect(result).toMatchObject({
    status: 'success',
    warnings: [expect.stringContaining('Move the purge tower clear of the parts')],
  });
});
