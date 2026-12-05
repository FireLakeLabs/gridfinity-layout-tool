import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { validateBookFile } from '@/shared/items/book/designFile';
import { command } from './preset';

it('checks the target size, repairs the SVG, and writes a valid design once', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'book-preset-'));
  try {
    const svg = join(temp, 'icon.svg');
    const output = join(temp, 'book.json');
    const args = ['illustrated', svg];
    const options = { title: 'Atlas', subtitle: 'Field Kit', color: '#337744', output };
    await writeFile(
      svg,
      '<svg xmlns="http://www.w3.org/2000/svg"><path fill-rule="evenodd" d="M0 0H50V50H0Z M24 12H24.2V38H24Z"/></svg>'
    );
    await expect(command.run(args, { ...options, size: '1x3x4' })).rejects.toThrow(
      /2 columns and 3 rows/
    );
    await expect(command.run(args, { ...options, 'no-repair': true })).rejects.toThrow(
      /cannot print/
    );
    expect(await command.run(args, options)).toMatchObject({
      file: output,
      changedPercent: expect.any(Number),
      repair: {
        widenedGaps: expect.any(Number),
        thickenedLines: expect.any(Number),
        removed: [],
        outlinesBefore: 2,
        outlinesAfter: 2,
      },
    });
    expect(validateBookFile(JSON.parse(await readFile(output, 'utf8')))).toHaveProperty('file');
    await expect(command.run(args, options)).rejects.toThrow(/destination/);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
