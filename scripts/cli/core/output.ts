import { access, mkdir } from 'node:fs/promises';
import { constants } from 'node:fs';
import { resolve } from 'node:path';
import { userError } from './result';

export async function outputDirectory(value: unknown): Promise<string> {
  if (typeof value !== 'string' || !value)
    userError('Supply an output directory with -o', '--output');
  const path = resolve(value);
  try {
    await mkdir(path, { recursive: true });
    await access(path, constants.W_OK | constants.X_OK);
  } catch (error) {
    if (
      ['EEXIST', 'ENOTDIR', 'EACCES', 'EPERM', 'EROFS'].includes(
        (error as NodeJS.ErrnoException).code ?? ''
      )
    ) {
      userError(`Cannot create or use output directory "${path}": ${String(error)}`, '--output');
    }
    throw error;
  }
  return path;
}
