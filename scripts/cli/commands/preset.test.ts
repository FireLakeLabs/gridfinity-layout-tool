import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { validateBookFile } from '@/shared/items/book/designFile';
import * as repair from '@/shared/utils/bookArtRepair';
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

it.each(['fidelity', 'minor loss'] as const)(
  'requires acceptance for %s and records it in the design',
  async (caseType) => {
    const temp = await mkdtemp(join(tmpdir(), 'book-preset-accept-'));
    const fix = vi.spyOn(repair, 'printableBookArt').mockImplementation((regions) => {
      const candidate = {
        regions,
        changedPercent: 7,
        repairReport: {
          widenedGaps: 0,
          thickenedLines: 0,
          outlinesBefore: 2,
          outlinesAfter: 1,
          removed: [{ shape: 1, kind: 'hole' as const, hole: 1, xMm: 12, yMm: 13 }],
        },
      };
      return caseType === 'fidelity' ? { issue: 'fidelity', candidate } : candidate;
    });
    try {
      const svg = join(temp, 'icon.svg');
      const output = join(temp, 'book.json');
      await writeFile(
        svg,
        '<svg xmlns="http://www.w3.org/2000/svg"><rect width="50" height="50"/></svg>'
      );
      const options = { title: 'Atlas', color: '#337744', output };
      await expect(command.run(['illustrated', svg], options)).rejects.toThrow(
        /shape 1 hole 1.*--accept-detail-loss or a larger panel/
      );
      await expect(
        command.run(['illustrated', svg], { ...options, 'accept-detail-loss': true })
      ).resolves.toMatchObject({
        repair: { acceptedDetailLoss: true, outlinesBefore: 2, outlinesAfter: 1 },
      });
      const design = JSON.parse(await readFile(output, 'utf8'));
      expect(validateBookFile(design)).toHaveProperty('file');
      expect(design.structure.jacket.decorations).toContainEqual(
        expect.objectContaining({
          kind: 'art',
          acceptedDetailLoss: true,
        })
      );
    } finally {
      fix.mockRestore();
      await rm(temp, { recursive: true, force: true });
    }
  }
);
