import { readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';

const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
export async function pruneCache(directory: string, eligible: (name: string) => boolean) {
  for (const name of await readdir(directory)) {
    if (!eligible(name)) continue;
    const path = join(directory, name);
    const info = await stat(path).catch(() => undefined);
    if (info && Date.now() - info.mtimeMs > MAX_AGE_MS) {
      await rm(path, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}
