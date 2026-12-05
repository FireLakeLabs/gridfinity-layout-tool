import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { cachedMesh, sourceFingerprint } from './cache';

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
    await expect(cachedMesh('test', { columns: 3 }, { cacheDir }, generate)).resolves.toMatchObject(
      { cacheHit: false }
    );
    await expect(
      cachedMesh('test', { columns: 2 }, { cacheDir, noCache: true }, generate)
    ).resolves.toMatchObject({ cacheHit: false });
  } finally {
    await rm(cacheDir, { recursive: true, force: true });
  }
}, 30_000);

it('invalidates the fingerprint for untracked source and installed dependency edits without git', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gridfinity-source-test-'));
  try {
    for (const name of ['src', 'packages', 'scripts', 'node_modules/mesh']) {
      await mkdir(join(root, name), { recursive: true });
    }
    for (const name of [
      'package.json',
      'pnpm-lock.yaml',
      'tsconfig.app.json',
      'node_modules/mesh/index.js',
    ]) {
      await writeFile(join(root, name), 'first');
    }
    const original = sourceFingerprint(root);
    for (const scratch of ['.vitest-cache', '.pnpm-task-run-state-v1', '.tmp']) {
      const output = join(root, 'node_modules', scratch);
      await mkdir(output);
      await writeFile(join(output, 'transient.json'), 'test and build state');
    }
    expect(sourceFingerprint(root)).toBe(original);
    await writeFile(join(root, 'src', 'untracked.ts'), 'new geometry source');
    const changed = sourceFingerprint(root);
    expect(changed).not.toBe(original);
    await writeFile(join(root, 'node_modules/mesh/index.js'), 'second');
    expect(sourceFingerprint(root)).not.toBe(changed);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
