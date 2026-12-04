import { parseArgs } from 'node:util';
import type { ParseArgsConfig } from 'node:util';
import type { BookBedSize } from '@/shared/utils/bookPlates';
import { userError } from './result';

export interface CommandOptions {
  readonly [key: string]: string | boolean | undefined;
}

export interface Command {
  readonly usage: string;
  readonly summary: string;
  readonly positionals: number;
  readonly options?: ParseArgsConfig['options'];
  readonly run: (args: readonly string[], options: CommandOptions) => Promise<unknown>;
}

export type CommandRegistry = Readonly<Record<string, () => Promise<{ command: Command }>>>;

export const cacheOptions = {
  'cache-dir': { type: 'string' },
  'no-cache': { type: 'boolean' },
} as const;

export function parseBed(value: CommandOptions[string], fallback: BookBedSize): BookBedSize {
  if (value === undefined) return fallback;
  const match = typeof value === 'string' && /^(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)$/i.exec(value);
  const x = match ? Number(match[1]) : 0;
  const y = match ? Number(match[2]) : 0;
  if (!(Number.isFinite(x) && Number.isFinite(y) && x > 0 && y > 0)) {
    userError('Use --bed WxD with positive dimensions in millimetres', '--bed');
  }
  return { x, y };
}

export async function dispatch(argv: readonly string[], registry: CommandRegistry) {
  const args = argv[0] === '--' ? argv.slice(1) : argv;
  const [name, ...rest] = args;
  if (!name || name === '--help' || name === '-h') {
    return {
      usage: 'gridfinity <command> [options]',
      commands: Object.fromEntries(
        Object.keys(registry).map((key) => [key, `gridfinity ${key} --help`])
      ),
    };
  }
  if (!Object.hasOwn(registry, name)) userError(`Unknown command "${name}"`);
  const { command } = await registry[name]();
  const options = { ...command.options, help: { type: 'boolean', short: 'h' } } as const;
  const parsed = parseCommandArgs(rest, options);
  if (parsed.values.help) return { usage: command.usage, summary: command.summary, options };
  if (parsed.positionals.length !== command.positionals) userError(`Usage: ${command.usage}`);
  return command.run(parsed.positionals, parsed.values);
}

function parseCommandArgs<T extends NonNullable<ParseArgsConfig['options']>>(
  args: string[],
  options: T
) {
  try {
    return parseArgs({ args, options, allowPositionals: true });
  } catch (error) {
    userError(error instanceof Error ? error.message : String(error));
  }
}
