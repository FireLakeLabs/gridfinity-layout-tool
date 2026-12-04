import { readFile } from 'node:fs/promises';
import { userError } from './result';

export async function readDesign(path: string): Promise<unknown> {
  let source: string;
  try {
    source = await readFile(path, 'utf8');
  } catch (error) {
    userError(`Cannot read design "${path}": ${String(error)}`, 'input');
  }
  try {
    return JSON.parse(source) as unknown;
  } catch (error) {
    userError(`Invalid design JSON: ${String(error)}`, '/');
  }
}
