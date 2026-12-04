import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import {
  access,
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { parseGcode, parseSlicerReport } from './parse';
import type { GcodeFacts, SlicerReport } from './parse';

export type { FilamentUsage } from './parse';

import { APP_IDS, profileMismatches, resolveProfiles } from './profiles';
import type { Slicer, ResolvedProfiles } from './profiles';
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
    return {
      status: 'not-available',
      reason: 'profiles',
      message: error instanceof Error ? error.message : String(error),
    };
  }
  const input = resolve(inputPath);
  if (!(await readableFile(input))) return failure(`Cannot read input 3MF: ${input}`);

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
    await copyFile(input, join(staged, 'input.3mf'));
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
        const result = await launch(['--uptodate', '--slice', '0', project]);
        diagnostics = result.stderr || result.stdout;
      } else {
        const result = await launch([...configureArgs, '--slice', '0', 'inputs/input.3mf']);
        diagnostics = result.stderr || result.stdout;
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
    if (report?.returnCode) {
      return {
        ...failure(
          [report.message ?? 'Slicer reported a failure.', diagnostics.trim()]
            .filter(Boolean)
            .join('\n'),
          report
        ),
        ...(report.message &&
        /outside (?:the )?(?:print|build|plate)|does not fit|empty plate/i.test(report.message)
          ? { userInput: true }
          : {}),
      };
    }
    if (commandError) {
      const error = commandError as Error & { stderr?: string; killed?: boolean };
      const message = error.killed
        ? 'Slicer stopped before completion (time or output limit).'
        : diagnostics || error.message;
      return failure(message, report, codeOf(error));
    }

    const gcodeFiles = (await readdir(directory)).filter((file) => file.endsWith('.gcode'));
    if (gcodeFiles.length !== 1) {
      return failure(
        `Expected one sliced plate, found ${gcodeFiles.length}. Check one exported 3MF plate at a time.`,
        report
      );
    }
    const gcodePath = join(directory, gcodeFiles[0]);
    const gcode = await readFile(gcodePath, 'utf8');
    const mismatches = profileMismatches(gcode, resolved.profiles);
    if (mismatches.length)
      return {
        status: 'unreliable',
        message:
          'The effective G-code configuration differs from the requested profiles. Check the selected presets or slice in the desktop app.',
        mismatches,
      };
    const facts = parseGcode(gcode);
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
      warnings: report?.warnings ?? [],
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
