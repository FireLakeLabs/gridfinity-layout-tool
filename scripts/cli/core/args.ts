import { parseArgs } from 'node:util';
import type { ParseArgsConfig } from 'node:util';
import type { Bed } from './component';
import { userError } from './result';

export interface CommandOptions {
  readonly [key: string]: string | boolean | undefined;
}

export interface Command {
  readonly usage: string;
  readonly summary: string;
  readonly help?: Readonly<Record<string, unknown>>;
  readonly positionals: number | readonly number[];
  readonly options?: ParseArgsConfig['options'];
  readonly optionDescriptions?: Readonly<Record<string, string>>;
  readonly run: (args: readonly string[], options: CommandOptions) => Promise<unknown>;
}

export type CommandRegistry = Readonly<Record<string, () => Promise<{ command: Command }>>>;

export const cacheOptions = {
  'cache-dir': { type: 'string' },
  'no-cache': { type: 'boolean' },
} as const;

export function parseBed(value: CommandOptions[string], fallback: Bed): Bed {
  if (value === undefined) return fallback;
  const match = typeof value === 'string' && /^(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)$/i.exec(value);
  const x = match ? Number(match[1]) : 0;
  const y = match ? Number(match[2]) : 0;
  if (!(Number.isFinite(x) && Number.isFinite(y) && x > 0 && y > 0)) {
    userError('Use --bed WxD with positive dimensions in millimetres', '--bed');
  }
  return { x, y };
}

const optionDescriptions: Readonly<Record<string, string>> = {
  help: 'Show command help.',
  schema: 'Include the full bin JSON schema.',
  output: 'Directory for generated files.',
  bed: 'Usable printer bed in millimetres. Default 270x270.',
  format: 'Print file format. Default 3mf. STL and STEP do not carry colour.',
  views: 'Comma-separated poses or camera names. Defaults depend on the component.',
  size: 'Pixel dimensions per render tile. Default 520x390.',
  draft: 'Build a simplified mesh where the component supports it.',
  mesh: 'Build exact geometry during validation.',
  'contact-sheet': 'Write a single contact sheet. Enabled by default.',
  'no-contact-sheet': 'Write one PNG per render panel.',
  'cache-dir': 'Override the platform cache directory or GRIDFINITY_CACHE_DIR.',
  'no-cache': 'Build without reading or writing mesh cache entries.',
  slicer: 'Slicer engine. Default snapmaker.',
  profiles: 'Directory with machine.json, process.json and pla.json. Default ./profiles.',
  printer: 'Installed machine preset name from --list-printers.',
  'list-printers': 'List discoverable printers for the selected slicer.',
  process: 'Override the installed printer’s default process preset.',
  filaments: 'Semicolon-separated preset names or filenames in toolhead order.',
  'slicer-command': 'Override the default Flatpak with an executable or JSON argument array.',
};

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
  if (parsed.values.help) {
    return {
      usage: command.usage,
      summary: command.summary,
      ...command.help,
      options: Object.fromEntries(
        Object.entries(options).map(([key, option]) => [
          key,
          { ...option, description: command.optionDescriptions?.[key] ?? optionDescriptions[key] },
        ])
      ),
    };
  }
  const counts =
    typeof command.positionals === 'number' ? [command.positionals] : command.positionals;
  if (!counts.includes(parsed.positionals.length)) userError(`Usage: ${command.usage}`);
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
