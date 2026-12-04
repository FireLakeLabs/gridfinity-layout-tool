import { describe, expect, it } from 'vitest';
import { dispatch, parseBed } from './args';
import type { Command, CommandRegistry } from './args';
import { runCli, userError } from './result';

const command: Command = {
  usage: 'gridfinity sample <design.json>',
  summary: 'Test command',
  positionals: 1,
  options: { output: { type: 'string', short: 'o' } },
  run: async (args, options) => ({ args, options }),
};
const registry = { sample: async () => ({ command }) } satisfies CommandRegistry;

describe('CLI dispatch', () => {
  it('handles global and per-command help and pnpm’s argument separator', async () => {
    await expect(dispatch(['--help'], registry)).resolves.toHaveProperty('commands.sample');
    await expect(dispatch(['sample', '-h'], registry)).resolves.toHaveProperty(
      'usage',
      command.usage
    );
    await expect(dispatch(['--', 'sample', 'design.json', '-o', 'out'], registry)).resolves.toEqual(
      {
        args: ['design.json'],
        options: { output: 'out' },
      }
    );
  });

  it.each([['missing'], ['sample'], ['sample', 'a', 'b'], ['sample', '--bogus'], ['toString']])(
    'classifies malformed input as a user error',
    async (...args) => {
      const result = await runCli(() => dispatch(args, registry));
      expect(result).toMatchObject({
        exitCode: 1,
        output: { ok: false, errors: [{ message: expect.any(String) }] },
      });
    }
  );

  it('parses a bed or reports the flag as the error path', () => {
    const fallback = { x: 270, y: 270 };
    expect(parseBed(undefined, fallback)).toEqual(fallback);
    expect(parseBed('256.5X210', fallback)).toEqual({ x: 256.5, y: 210 });
    expect(() => parseBed('0x10', fallback)).toThrow();
    expect(() => parseBed('270', fallback)).toThrow();
    expect(() => parseBed(`10x${'9'.repeat(400)}`, fallback)).toThrow();
  });
});

describe('CLI result', () => {
  it('returns success, field-specific user failures and internal failures', async () => {
    await expect(runCli(async () => ({ files: [] }))).resolves.toEqual({
      exitCode: 0,
      output: { ok: true, result: { files: [] } },
    });
    await expect(
      runCli(async () => userError('Invalid span', '/structure/columns'))
    ).resolves.toEqual({
      exitCode: 1,
      output: { ok: false, errors: [{ message: 'Invalid span', path: '/structure/columns' }] },
    });
    await expect(
      runCli(async () => {
        throw new Error('Build failed');
      })
    ).resolves.toEqual({
      exitCode: 2,
      output: { ok: false, errors: [{ message: 'Build failed' }] },
    });
  });
});
