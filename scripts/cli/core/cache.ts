import { lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deserialize, serialize } from 'node:v8';
import type { CommandOptions } from './args';
import { pruneCache } from '../cacheRetention';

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

const DEPENDENCY_SCRATCH = new Set([
  '.cache',
  '.pnpm-task-run-state-v1',
  '.tmp',
  '.vite',
  '.vite-temp',
  '.vitest-cache',
]);

export function sourceFingerprint(root: string): string {
  const digest = createHash('sha256');
  const seen = new Set<string>();
  function walk(path: string, contents: boolean) {
    const info = lstatSync(path, { bigint: true });
    digest.update(JSON.stringify([path, info.isDirectory(), info.isSymbolicLink()]));
    if (!contents && !info.isDirectory()) {
      digest.update(
        JSON.stringify([
          String(info.ino),
          String(info.dev),
          String(info.ctimeNs),
          String(info.size),
        ])
      );
    }
    if (info.isSymbolicLink()) {
      const target = realpathSync(path);
      digest.update(target);
      if (!seen.has(target)) walk(target, contents);
    } else if (info.isDirectory() && !seen.has(path)) {
      seen.add(path);
      for (const child of readdirSync(path).sort()) {
        if (basename(path) === 'node_modules' && DEPENDENCY_SCRATCH.has(child)) continue;
        walk(join(path, child), contents && child !== 'node_modules');
      }
    } else if (info.isFile() && contents) {
      const bytes = readFileSync(path);
      digest.update(String(bytes.byteLength) + ':').update(bytes);
    }
  }
  for (const path of [
    'src',
    'packages',
    'scripts',
    'pnpm-lock.yaml',
    'package.json',
    'tsconfig.app.json',
  ]) {
    walk(join(root, path), true);
  }
  walk(join(root, 'node_modules'), false);
  return digest.update(process.versions.node).digest('hex');
}

export async function cachedMesh<T>(
  type: string,
  key: unknown,
  options: MeshCacheOptions,
  generate: () => Promise<T>
): Promise<{ value: T; cacheHit: boolean }> {
  if (options.noCache) return { value: await generate(), cacheHit: false };
  const dir = cacheDir(options);
  let version;
  try {
    version = sourceFingerprint(repo);
  } catch {
    return { value: await generate(), cacheHit: false };
  }
  const path = join(dir, `${type}-${hash(JSON.stringify([version, key]))}.mesh`);
  try {
    const file = await readFile(path);
    const payload = file.subarray(64);
    if (file.subarray(0, 64).toString() === hash(payload)) {
      return { value: deserialize(payload) as T, cacheHit: true };
    }
  } catch {
    // V8 can reject an intact payload from an older serialization format.
  }
  const value = await generate();
  try {
    if (sourceFingerprint(repo) !== version) return { value, cacheHit: false };
  } catch {
    return { value, cacheHit: false };
  }
  const data = serialize(value);
  await mkdir(dir, { recursive: true });
  const temp = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, Buffer.concat([Buffer.from(hash(data)), data]), { flag: 'wx' });
    await rename(temp, path);
    await pruneCache(dir, (name) => /^[a-z]+-[0-9a-f]{64}\.mesh$/.test(name));
  } finally {
    await rm(temp, { force: true });
  }
  return { value, cacheHit: false };
}
