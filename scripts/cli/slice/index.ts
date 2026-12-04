import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { access, copyFile, mkdir, mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { parseGcode, parseSlicerReport } from './parse';
import type { GcodeFacts, SlicerReport } from './parse';

export type { FilamentUsage } from './parse';

const APP_IDS = {
  snapmaker: 'io.github.Snapmaker.Snapmaker_Orca',
  orca: 'com.orcaslicer.OrcaSlicer',
} as const;

export type Slicer = keyof typeof APP_IDS;

export interface SliceOptions {
  readonly slicer: Slicer;
  readonly profileDirectory: string;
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
      readonly warnings: readonly string[];
    } & GcodeFacts)
  | {
      readonly status: 'not-available';
      readonly reason: 'slicer' | 'profiles';
      readonly message: string;
    }
  | {
      readonly status: 'error';
      readonly message: string;
      readonly exitCode: number | null;
      readonly warnings: readonly string[];
    };

const codeOf = (error: unknown): unknown => (error as NodeJS.ErrnoException | undefined)?.code;

function failure(message: string, report?: SlicerReport, exitCode?: unknown): SliceResult {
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

  const filaments = options.filamentProfiles ?? Array<string>(4).fill('pla.json');
  if (filaments.length === 0) return failure('Specify at least one filament profile.');
  const sources = ['machine.json', 'process.json', ...filaments].map((file) =>
    resolve(options.profileDirectory, file)
  );
  for (const path of new Set(sources)) {
    if (!(await readableFile(path))) {
      return {
        status: 'not-available',
        reason: 'profiles',
        message: `Slicer profile not available: ${path}`,
      };
    }
  }

  const input = resolve(inputPath);
  if (!(await readableFile(input))) return failure(`Cannot read input 3MF: ${input}`);

  const parent = resolve(
    options.outputDirectory ??
      join(process.env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'gridfinity', 'slice')
  );
  let directory: string | undefined;
  let keepOutput = false;
  try {
    await mkdir(parent, { recursive: true });
    directory = await mkdtemp(join(parent, 'slice-'));
    const staged = join(directory, 'inputs');
    const temp = join(directory, 'tmp');
    await mkdir(staged);
    await mkdir(temp);
    await copyFile(input, join(staged, 'input.3mf'));
    const profileArgs = sources.map((_, index) => `inputs/profile-${index}.json`);
    for (const [index, source] of sources.entries()) {
      await copyFile(source, join(directory, profileArgs[index]));
    }

    const [executable, ...prefix] = options.command ?? [
      'flatpak',
      'run',
      '--unshare=network',
      `--env=TMPDIR=${temp}`,
      `--filesystem=${directory}`,
      app,
    ];
    const args = [
      ...prefix,
      '--datadir',
      join(directory, 'data'),
      '--debug',
      '2',
      '--load-settings',
      profileArgs.slice(0, 2).join(';'),
      '--load-filaments',
      profileArgs.slice(2).join(';'),
      '--arrange',
      '0',
      '--slice',
      '0',
      '--outputdir',
      directory,
      'inputs/input.3mf',
    ];
    let commandError: unknown;
    const start = performance.now();
    try {
      await run(executable.includes('/') ? resolve(executable) : executable, args, {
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
    } catch (error) {
      if (codeOf(error) === 'ENOENT') return missingSlicer(executable);
      commandError = error;
    }
    const elapsedMs = Math.round(performance.now() - start);

    let report: SlicerReport | undefined;
    try {
      report = parseSlicerReport(await readFile(join(directory, 'result.json'), 'utf8'));
    } catch (error) {
      if (!commandError || codeOf(error) !== 'ENOENT') throw error;
    }
    if (report?.returnCode) {
      return failure(report.message ?? 'Slicer reported a failure.', report);
    }
    if (commandError) {
      const error = commandError as Error & { stderr?: string; killed?: boolean };
      const message = error.killed
        ? 'Slicer stopped before completion (time or output limit).'
        : error.stderr?.trim().slice(-2000) || error.message;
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
    const facts = parseGcode(await readFile(gcodePath, 'utf8'));
    await rm(staged, { recursive: true, force: true });
    await rm(join(directory, 'data'), { recursive: true, force: true });
    await rm(temp, { recursive: true, force: true });
    keepOutput = true;
    return { status: 'success', gcodePath, elapsedMs, warnings: report?.warnings ?? [], ...facts };
  } catch (error) {
    return failure(error instanceof Error ? error.message : String(error));
  } finally {
    if (directory && !keepOutput) {
      await rm(directory, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}
