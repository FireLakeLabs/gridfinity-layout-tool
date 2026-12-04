import { readFile, stat } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { unzipSync } from 'fflate';
import { cacheDir, cacheOptionsFromArgs } from '../core/cache';
import type { Command, CommandOptions } from '../core/args';
import { userError } from '../core/result';
import { sliceCheck } from '../slice';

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
    // Malformed command arrays are reported as user input errors.
  }
  userError(
    'Supply an executable or a JSON array of executable and leading arguments',
    '--slicer-command'
  );
}

async function checkSlice([path]: readonly string[], options: CommandOptions) {
  const slicer = options.slicer ?? 'snapmaker';
  if (slicer !== 'snapmaker' && slicer !== 'orca')
    userError('Choose snapmaker or orca', '--slicer');
  const profileDirectory = resolve(
    typeof options.profiles === 'string' ? options.profiles : 'profiles'
  );
  const command = slicerCommand(options['slicer-command']);
  const input = resolve(path);
  await checkInput(input);
  const result = await sliceCheck(input, {
    slicer,
    profileDirectory,
    command,
    outputDirectory: join(cacheDir(cacheOptionsFromArgs(options)), 'slice'),
  });
  if (result.status === 'error') {
    const warnings = result.warnings.length ? ` Warnings: ${result.warnings.join('; ')}` : '';
    const message = `${result.message}${warnings}`;
    if (result.exitCode === null) throw new Error(message);
    userError(message, 'input');
  }
  return { input, slicer, profileDirectory, available: result.status === 'success', ...result };
}

export const command: Command = {
  usage:
    'gridfinity slice-check <file.3mf> [--slicer snapmaker|orca] [--profiles DIR] [--slicer-command COMMAND] [--cache-dir DIR]',
  summary:
    'Slice one plate with Snapmaker Orca by default. Profiles default to ./profiles. A native command can be an executable or JSON argument array. Missing slicer or profiles returns available: false.',
  positionals: 1,
  options: {
    slicer: { type: 'string' },
    profiles: { type: 'string' },
    'slicer-command': { type: 'string' },
    'cache-dir': { type: 'string' },
  },
  run: checkSlice,
};
