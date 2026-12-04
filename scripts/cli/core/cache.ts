import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deserialize, serialize } from 'node:v8';
import type { CommandOptions } from './args';

export interface MeshCacheOptions {
  readonly cacheDir?: string;
  readonly noCache?: boolean;
}

export function cacheOptionsFromArgs(options: CommandOptions): MeshCacheOptions {
  return {
    cacheDir: typeof options['cache-dir'] === 'string' ? options['cache-dir'] : undefined,
    noCache: options['no-cache'] === true,
  };
}

export function cacheDir(options: MeshCacheOptions): string {
  const base =
    process.platform === 'darwin'
      ? join(homedir(), 'Library', 'Caches')
      : process.platform === 'win32'
        ? process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local')
        : process.env.XDG_CACHE_HOME || join(homedir(), '.cache');
  return resolve(options.cacheDir ?? process.env.GRIDFINITY_CACHE_DIR ?? join(base, 'gridfinity'));
}

const repo = fileURLToPath(new URL('../../../', import.meta.url));

function hash(value: string | Uint8Array): string {
  return createHash('sha256').update(value).digest('hex');
}

function version() {
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' });
  const changes = execFileSync(
    'git',
    [
      'diff',
      '--no-ext-diff',
      '--binary',
      'HEAD',
      '--',
      'src',
      'packages',
      'scripts/cli/core',
      'pnpm-lock.yaml',
    ],
    { cwd: repo, maxBuffer: 64 * 1024 * 1024 }
  );
  return [head.trim(), hash(changes), process.versions.v8, 'book-mesh-1'];
}

export async function cachedMesh<T>(
  type: string,
  key: unknown,
  options: MeshCacheOptions,
  generate: () => Promise<T>
): Promise<{ value: T; cacheHit: boolean }> {
  if (options.noCache) return { value: await generate(), cacheHit: false };
  const dir = cacheDir(options);
  const path = join(dir, `${type}-${hash(JSON.stringify([version(), key]))}.mesh`);
  try {
    const file = await readFile(path);
    const payload = file.subarray(64);
    if (file.subarray(0, 64).toString() === hash(payload)) {
      return { value: deserialize(payload) as T, cacheHit: true };
    }
  } catch {
    // An unreadable or obsolete entry can be rebuilt.
  }
  const value = await generate();
  const data = serialize(value);
  await mkdir(dir, { recursive: true });
  const temp = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, Buffer.concat([Buffer.from(hash(data)), data]), { flag: 'wx' });
    await rename(temp, path);
  } finally {
    await rm(temp, { force: true });
  }
  return { value, cacheHit: false };
}
