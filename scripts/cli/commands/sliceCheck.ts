import { readFile, stat } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { unzipSync } from 'fflate';
import { cacheDir, cacheOptionsFromArgs } from '../core/cache';
import type { Command, CommandOptions } from '../core/args';
import { userError } from '../core/result';
import { listPrinters, sliceCheck } from '../slice';

async function checkInput(path: string): Promise<void> {
  if (extname(path).toLowerCase() !== '.3mf') userError('Expected a .3mf file', 'input');
  try {
    if (!(await stat(path)).isFile()) userError('Expected a regular .3mf file', 'input');
  } catch {
    userError(`Cannot read 3MF file: ${path}`, 'input');
  }
  const names: string[] = [];
  try {
    unzipSync(await readFile(path), {
      filter: ({ name }) => {
        names.push(name);
        return false;
      },
    });
  } catch {
    userError('Cannot read the 3MF archive', 'input');
  }
  if (
    !names.includes('[Content_Types].xml') ||
    !names.some((name) => name.startsWith('3D/') && name.endsWith('.model'))
  ) {
    userError('3MF archive is missing its model or content manifest', 'input');
  }
}

function slicerCommand(value: CommandOptions[string]): [string, ...string[]] | undefined {
  if (typeof value !== 'string') return undefined;
  if (value.trim() && !value.trimStart().startsWith('[')) return [value];
  const invalid = () =>
    userError(
      'Supply an executable or a JSON array of executable and leading arguments',
      '--slicer-command'
    );
  try {
    const parts: unknown = JSON.parse(value);
    if (
      Array.isArray(parts) &&
      typeof parts[0] === 'string' &&
      parts[0].trim() &&
      parts.every((part: unknown): part is string => typeof part === 'string')
    ) {
      return [parts[0], ...parts.slice(1)];
    }
  } catch {
    return invalid();
  }
  return invalid();
}

async function checkSlice([path]: readonly string[], options: CommandOptions) {
  const slicer = options.slicer ?? 'snapmaker';
  if (slicer !== 'snapmaker' && slicer !== 'orca')
    userError('Choose snapmaker or orca', '--slicer');
  if (options['list-printers']) {
    if (path) userError('Use --list-printers without an input file', 'input');
    return { slicer, printers: await listPrinters(slicer) };
  }
  const printer = typeof options.printer === 'string' ? options.printer : undefined;
  const processProfile = typeof options.process === 'string' ? options.process : undefined;
  const filamentProfiles =
    typeof options.filaments === 'string'
      ? options.filaments.split(';').map((name) => name.trim())
      : undefined;
  if (filamentProfiles?.some((name) => !name))
    userError('Supply a semicolon-separated profile for each toolhead', '--filaments');
  if (printer && options.profiles) userError('Choose --printer or --profiles', '--profiles');
  if (processProfile && !printer) userError('--process requires --printer', '--process');
  const profileDirectory = resolve(
    typeof options.profiles === 'string' ? options.profiles : 'profiles'
  );
  const command = slicerCommand(options['slicer-command']);
  if (!path) userError('Supply one 3MF input or use --list-printers', 'input');
  const input = resolve(path);
  await checkInput(input);
  const result = await sliceCheck(input, {
    slicer,
    profileDirectory,
    printer,
    processProfile,
    filamentProfiles,
    command,
    outputDirectory: join(cacheDir(cacheOptionsFromArgs(options)), 'slice'),
  });
  if (result.status === 'error') {
    const warnings = result.warnings.length ? ` Warnings: ${result.warnings.join('; ')}` : '';
    const message = `${result.message}${warnings}`;
    if (result.userInput) userError(message, result.path ?? 'input');
    throw new Error(message);
  }
  return {
    input,
    slicer,
    ...(printer ? { printer } : { profileDirectory }),
    available: result.status === 'success',
    ...result,
  };
}

export const command: Command = {
  usage:
    'gridfinity slice-check <file.3mf> [--slicer snapmaker|orca] [--printer NAME | --profiles DIR] [--process NAME] [--filaments LIST] [--slicer-command COMMAND] [--cache-dir DIR] | gridfinity slice-check --list-printers [--slicer snapmaker|orca]',
  summary:
    'Slice one plate with Snapmaker Orca by default. List installed JSON machine presets with --list-printers. --profiles defaults to ./profiles and requires machine.json, process.json and pla.json. --filaments takes semicolon-separated names or filenames in toolhead order. Only status success includes estimates.',
  positionals: [0, 1],
  options: {
    slicer: { type: 'string' },
    profiles: { type: 'string' },
    printer: { type: 'string' },
    process: { type: 'string' },
    filaments: { type: 'string' },
    'list-printers': { type: 'boolean' },
    'slicer-command': { type: 'string' },
    'cache-dir': { type: 'string' },
  },
  run: checkSlice,
};
