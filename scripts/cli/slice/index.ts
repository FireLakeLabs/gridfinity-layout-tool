import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { access, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { parseGcode, parseSlicerReport } from './parse';
import type { GcodeFacts, SlicerReport } from './parse';

export type { FilamentUsage } from './parse';

import {
  APP_IDS,
  effectiveConfig,
  PresetSelectionError,
  profileMismatches,
  profileSelectionIssue,
  resolveProfiles,
} from './profiles';
import type { Slicer, ResolvedProfiles } from './profiles';
import { placementMismatches, readPlate } from './plate';
import { pruneCache } from '../cacheRetention';
export { listPrinters } from './profiles';
export type { Slicer } from './profiles';

export interface SliceOptions {
  readonly slicer: Slicer;
  readonly profileDirectory: string;
  readonly printer?: string;
  readonly processProfile?: string;
  /** Filament profiles in toolhead order, relative to profileDirectory. Defaults to pla.json on four toolheads. */
  readonly filamentProfiles?: readonly string[];
  /** Executable and leading arguments for a native install or wrapper, without shell interpolation. */
  readonly command?: readonly [executable: string, ...leadingArgs: string[]];
  /** Fresh run directory created here. Defaults to the Gridfinity CLI cache. */
  readonly outputDirectory?: string;
  readonly timeoutMs?: number;
}

export type SliceResult =
  | ({
      readonly status: 'success';
      readonly gcodePath: string;
      readonly elapsedMs: number;
      readonly verifiedProfiles: readonly string[];
      readonly warnings: readonly string[];
    } & GcodeFacts)
  | {
      readonly status: 'not-available';
      readonly reason: 'slicer' | 'profiles';
      readonly message: string;
    }
  | {
      readonly status: 'unreliable';
      readonly message: string;
      readonly mismatches: readonly string[];
    }
  | {
      readonly status: 'error';
      readonly message: string;
      readonly exitCode: number | null;
      readonly userInput?: boolean;
      readonly path?: string;
      readonly warnings: readonly string[];
    };

const codeOf = (error: unknown): unknown => (error as NodeJS.ErrnoException | undefined)?.code;

function failure(
  message: string,
  report?: SlicerReport,
  exitCode?: unknown
): Extract<SliceResult, { status: 'error' }> {
  return {
    status: 'error',
    message,
    exitCode: report?.returnCode || (typeof exitCode === 'number' ? exitCode : null),
    warnings: report?.warnings ?? [],
  };
}

function missingSlicer(name: string): SliceResult {
  return { status: 'not-available', reason: 'slicer', message: `Slicer not available: ${name}` };
}

async function readableFile(path: string): Promise<boolean> {
  try {
    await access(path, constants.R_OK);
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

export async function sliceCheck(inputPath: string, options: SliceOptions): Promise<SliceResult> {
  const run = promisify(execFile);
  const app = APP_IDS[options.slicer];
  if (!options.command) {
    try {
      await run('flatpak', ['info', app], { timeout: 5000 });
    } catch {
      return missingSlicer(`${app} (Flatpak)`);
    }
  }

  if (options.command?.[0].includes('/') && !(await readableFile(resolve(options.command[0])))) {
    return missingSlicer(options.command[0]);
  }
  const filaments = options.filamentProfiles;
  if (filaments?.length === 0) return failure('Specify at least one filament profile.');
  if (!options.printer) {
    const names = ['machine.json', 'process.json', ...(filaments ?? ['pla.json'])];
    const missing = [];
    for (const file of new Set(names)) {
      const path = resolve(options.profileDirectory, file);
      if (!(await readableFile(path))) missing.push(path);
    }
    if (missing.length)
      return {
        status: 'not-available',
        reason: 'profiles',
        message: `Missing slicer profiles: ${missing.join(', ')}. Supply machine.json, process.json and pla.json or select --printer.`,
      };
  }
  let resolved: ResolvedProfiles;
  try {
    resolved = await resolveProfiles(options.slicer, options.profileDirectory, {
      printer: options.printer,
      process: options.processProfile,
      filaments,
    });
  } catch (error) {
    if (error instanceof PresetSelectionError)
      return { ...failure(error.message), userInput: true, path: error.path };
    return {
      status: 'not-available',
      reason: 'profiles',
      message: error instanceof Error ? error.message : String(error),
    };
  }
  const input = resolve(inputPath);
  const userFailure = (message: string, path: string) => ({
    ...failure(message),
    userInput: true,
    path,
  });
  if (!(await readableFile(input))) return userFailure(`Cannot read input 3MF: ${input}`, 'input');
  const inputData = await readFile(input);
  let plate;
  try {
    plate = readPlate(inputData);
  } catch (error) {
    return userFailure(error instanceof Error ? error.message : String(error), 'input');
  }
  const selectionIssue = profileSelectionIssue(resolved, plate.toolheads);
  if (selectionIssue)
    return userFailure(
      selectionIssue.message,
      !options.printer && selectionIssue.path === '--process' ? '--profiles' : selectionIssue.path
    );
  const missing = plate.toolheads.filter((tool) => tool > resolved.profiles.length - 2);
  if (missing.length)
    return userFailure(
      `Missing filament presets for toolheads ${missing.join(', ')}. Supply presets in toolhead order, including any unused slots before them.`,
      '--filaments'
    );

  const parent = resolve(
    options.outputDirectory ??
      join(process.env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'gridfinity', 'slice')
  );
  if (!options.command && parent.includes(':')) {
    return {
      ...failure(
        `Flatpak treats a colon as a filesystem access suffix. Choose a --cache-dir without ':' (received "${parent}").`
      ),
      userInput: true,
      path: '--cache-dir',
    };
  }
  let directory: string | undefined;
  let keepOutput = false;
  try {
    await mkdir(parent, { recursive: true });
    await pruneCache(parent, (name) => /^slice-[a-z0-9]+$/i.test(name));
    directory = await mkdtemp(join(parent, 'slice-'));
    const staged = join(directory, 'inputs');
    const temp = join(directory, 'tmp');
    await mkdir(staged);
    await mkdir(temp);
    await writeFile(join(staged, 'input.3mf'), inputData);
    const profileArgs = resolved.profiles.map((_, index) => `inputs/profile-${index}.json`);
    for (const [index, profile] of resolved.profiles.entries()) {
      await writeFile(join(directory, profileArgs[index]), JSON.stringify(profile));
    }

    const [executable, ...prefix] = options.command ?? [
      'flatpak',
      'run',
      '--unshare=network',
      `--env=TMPDIR=${temp}`,
      `--filesystem=${directory}`,
      app,
    ];
    const commonArgs = [
      ...prefix,
      '--datadir',
      join(directory, 'data'),
      '--debug',
      '2',
      '--arrange',
      '0',
      '--outputdir',
      directory,
    ];
    const configureArgs = [
      '--load-settings',
      profileArgs.slice(0, 2).join(';'),
      '--load-filaments',
      profileArgs.slice(2).join(';'),
    ];
    const launch = (args: string[]) =>
      run(executable.includes('/') ? resolve(executable) : executable, [...commonArgs, ...args], {
        cwd: directory,
        env: {
          ...process.env,
          TMPDIR: temp,
          TMP: temp,
          TEMP: temp,
          XDG_CACHE_HOME: join(parent, 'xdg'),
        },
        timeout: options.timeoutMs ?? 180_000,
        maxBuffer: 4 * 1024 * 1024,
      });
    let commandError: unknown;
    let diagnostics = '';
    const start = performance.now();
    try {
      if (resolved.refreshNativePresets && !options.command) {
        // Seed the project with named presets so Orca can apply its installed OPC library.
        const project = 'inputs/resolved.3mf';
        await launch([...configureArgs, '--export-3mf', project, 'inputs/input.3mf']);
        await rm(join(directory, 'result.json'), { force: true });
        const result = await launch(['--uptodate', '--orient', '0', '--slice', '0', project]);
        diagnostics = [result.stderr, result.stdout].filter(Boolean).join('\n');
      } else {
        const result = await launch([
          ...configureArgs,
          '--orient',
          '0',
          '--slice',
          '1',
          'inputs/input.3mf',
        ]);
        diagnostics = [result.stderr, result.stdout].filter(Boolean).join('\n');
      }
    } catch (error) {
      if (codeOf(error) === 'ENOENT') return missingSlicer(executable);
      const { stdout, stderr } = error as { stdout?: string; stderr?: string };
      diagnostics = [stderr, stdout].filter(Boolean).join('\n').trim().slice(-2000);
      commandError = error;
    }
    const elapsedMs = Math.round(performance.now() - start);

    let report: SlicerReport | undefined;
    try {
      report = parseSlicerReport(await readFile(join(directory, 'result.json'), 'utf8'));
    } catch (error) {
      if (codeOf(error) !== 'ENOENT') throw error;
    }
    const tower = /(?:prime|wipe)\s*tower/i;
    const towerTooClose = /(?:prime|wipe)\s*tower[^\n]*too close/i;
    const towerAdvice =
      'Move the purge tower clear of the parts in the desktop slicer, or use local --profiles with a process preset that positions it in a free area, then slice again.';
    if (report?.returnCode || commandError) {
      const error = commandError as (Error & { killed?: boolean }) | undefined;
      const message = [report?.message, diagnostics].filter(Boolean).join('\n').trim();
      const details = [message, ...(report?.warnings ?? [])].join('\n');
      const failed = failure(
        message ||
          (error?.killed
            ? 'Slicer stopped before completion (time or output limit).'
            : (error?.message ?? 'Slicer reported a failure.')),
        report,
        codeOf(error)
      );
      if (tower.test(details) && /conflict|colli|too close/i.test(details)) {
        const confirmed =
          /conflicts? found between[^\n]*(?:prime|wipe)\s*tower|(?:prime|wipe)\s*tower[^\n]*(?:collid|too close)/i.test(
            details
          );
        return {
          ...failed,
          message: `${confirmed ? 'The slicer reported a purge tower collision or insufficient clearance.' : 'The slicer reported a toolpath collision. Check whether the purge tower overlaps a part.'} ${towerAdvice}\n${failed.message}`,
          userInput: true,
          path: 'input',
        };
      }
      if (
        /printer is not compatible with the process preset|process (?:preset )?not compatible with printer/i.test(
          details
        )
      )
        return { ...failed, userInput: true, path: options.printer ? '--process' : '--profiles' };
      if (
        /outside (?:the )?(?:print|build|plate)|does not fit|empty plate|plate has nothing to slice/i.test(
          details
        )
      )
        return { ...failed, userInput: true };
      return failed;
    }

    const gcodeFiles = (await readdir(directory)).filter((file) => file.endsWith('.gcode'));
    if (gcodeFiles.length !== 1 || /^plate_(?!1\.)\d+\.gcode$/i.test(gcodeFiles[0])) {
      return {
        status: 'unreliable',
        message: 'Could not verify the sliced plate.',
        mismatches: [`Expected G-code for plate 1, found ${gcodeFiles.join(', ') || 'none'}`],
      };
    }
    const gcodePath = join(directory, gcodeFiles[0]);
    const gcode = await readFile(gcodePath, 'utf8');
    const mismatches = [
      ...profileMismatches(gcode, resolved.profiles),
      ...placementMismatches(gcode, plate),
    ];
    const facts = parseGcode(gcode);
    const selected = new Set(
      [...gcode.matchAll(/^T(\d+)\s*(?:;[^\r\n]*)?$/gm)].map(([, tool]) => Number(tool) + 1)
    );
    const used = facts.filament
      .filter(({ grams, metres }) => (grams ?? 0) > 0 || (metres ?? 0) > 0)
      .map(({ toolhead }) => toolhead);
    const missingTools = plate.toolheads.filter(
      (tool) =>
        !used.includes(tool) || (!selected.has(tool) && !(tool === 1 && selected.size === 0))
    );
    const extraTools = used.filter((tool) => !plate.toolheads.includes(tool));
    if (missingTools.length)
      mismatches.push(`No verified extrusion on toolheads ${missingTools.join(', ')}`);
    if (extraTools.length)
      mismatches.push(`Unexpected extrusion on toolheads ${extraTools.join(', ')}`);
    if (facts.toolChanges < plate.toolheads.length - 1)
      mismatches.push(
        `Only ${facts.toolChanges} tool changes for ${plate.toolheads.length} assigned toolheads`
      );
    const objects = new Set(
      [...gcode.matchAll(/^; printing object (.+)$/gm)].map(([, name]) => name.trim())
    );
    if (objects.size && objects.size !== plate.objectCount)
      mismatches.push(`Printed ${objects.size} objects, expected ${plate.objectCount}`);
    if (report?.plateIds.length && (report.plateIds.length !== 1 || report.plateIds[0] !== 1))
      mismatches.push(`Sliced plate IDs ${report.plateIds.join(', ')}, expected plate 1`);
    if (
      report?.warnings.some((warning) =>
        /outside|dropped|moved|empty plate|excluded|skipped object/i.test(warning)
      )
    )
      mismatches.push(...report.warnings);
    if (plate.inlays) {
      const fields = effectiveConfig(gcode);
      const first = fields.get('initial_layer_print_height') ?? fields.get('first_layer_height');
      if (Number(first) !== 0.25 || Number(fields.get('layer_height')) !== 0.2)
        mismatches.push(
          'Book box inlays require a 0.25 mm first layer and 0.2 mm subsequent layers'
        );
      const nozzles = fields.get('nozzle_diameter')?.split(',') ?? [];
      if (plate.toolheads.some((tool) => Number(nozzles[tool - 1] ?? nozzles[0]) !== 0.4))
        mismatches.push('Book box inlays require 0.4 mm nozzles');
    }
    if (mismatches.length)
      return {
        status: 'unreliable',
        message: 'The slice could not be verified against the plate and requested profiles.',
        mismatches,
      };
    if (!facts.estimatedPrintSeconds || !facts.layerCount)
      return failure('G-code is missing a positive time estimate or layer count.', report);
    await rm(staged, { recursive: true, force: true });
    await rm(join(directory, 'data'), { recursive: true, force: true });
    await rm(temp, { recursive: true, force: true });
    keepOutput = true;
    return {
      status: 'success',
      gcodePath,
      elapsedMs,
      verifiedProfiles: resolved.sources,
      warnings: [
        ...(report?.warnings ?? []),
        ...([diagnostics, ...(report?.warnings ?? [])].some((line) => towerTooClose.test(line))
          ? [towerAdvice]
          : []),
      ],
      ...facts,
    };
  } catch (error) {
    return failure(error instanceof Error ? error.message : String(error));
  } finally {
    if (directory && !keepOutput) {
      await rm(directory, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}
