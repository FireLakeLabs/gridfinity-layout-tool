import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { cachedMesh } from './cache';

it('rebuilds a corrupt cache entry and bypasses the cache when requested', async () => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'gridfinity-cli-cache-test-'));
  try {
    const generate = async () => new Float32Array([1, 2, 3]);
    const entry = () => cachedMesh('test', { columns: 2 }, { cacheDir }, generate);
    await expect(entry()).resolves.toMatchObject({ cacheHit: false });
    await expect(entry()).resolves.toEqual({ cacheHit: true, value: await generate() });
    const [file] = await readdir(cacheDir);
    await writeFile(join(cacheDir, file), 'corrupted');
    await expect(entry()).resolves.toMatchObject({ cacheHit: false });
    await expect(entry()).resolves.toMatchObject({ cacheHit: true });
    await expect(
      cachedMesh('test', { columns: 2 }, { cacheDir, noCache: true }, generate)
    ).resolves.toMatchObject({ cacheHit: false });
  } finally {
    await rm(cacheDir, { recursive: true, force: true });
  }
});
