import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { exportDesign } from '../commands/export';
import { renderDesign } from '../commands/render';
import { validate } from '../commands/validate';
import { componentNamed } from '../core/registry';

it('dispatches a standalone bin through the app validator, generator and exporters', async () => {
  const output = await mkdtemp(join(tmpdir(), 'gridfinity-bin-cli-'));
  try {
    const path = 'docs/schemas/examples/bin-design-minimal.json';
    expect(await componentNamed('bin').describe()).toMatchObject({
      kind: 'bin',
      schema: { properties: { params: expect.any(Object) } },
    });
    expect(await validate([path], { mesh: true })).toMatchObject({
      kind: 'bin',
      bins: [
        {
          sizeMm: { x: 83.5, y: 83.5, z: 25.4 },
          mesh: { quality: 'exact', triangleCount: expect.any(Number) },
        },
      ],
    });
    const rendered = await renderDesign([path], { output, size: '160x120' });
    expect((await readFile(rendered.bins[0].images[0].path)).subarray(1, 4).toString()).toBe('PNG');
    for (const format of ['3mf', 'stl', 'step']) {
      const result = await exportDesign([path], { output, format });
      const file = result.bins[0].files[0];
      expect(file.path).toMatch(new RegExp(`\\.${format}$`));
      expect((await readFile(file.path)).length).toBeGreaterThan(84);
    }
  } finally {
    await rm(output, { recursive: true, force: true });
  }
}, 120_000);
