import { execFile } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';

export const APP_IDS = {
  snapmaker: 'io.github.Snapmaker.Snapmaker_Orca',
  orca: 'com.orcaslicer.OrcaSlicer',
} as const;
export type Slicer = keyof typeof APP_IDS;

type Preset = Record<string, unknown>;
type IndexedPreset = { readonly path: string; readonly data: Preset };
const share = { snapmaker: 'Snapmaker_Orca', orca: 'OrcaSlicer' };

async function installedRoot(slicer: Slicer): Promise<string | undefined> {
  try {
    const run = promisify(execFile);
    const { stdout } = await run('flatpak', ['info', '--show-location', APP_IDS[slicer]], {
      timeout: 5000,
    });
    return join(stdout.trim(), 'files', 'share', share[slicer], 'profiles');
  } catch {
    return undefined;
  }
}

async function readPreset(path: string): Promise<IndexedPreset> {
  const data: unknown = JSON.parse((await readFile(path, 'utf8')).replace(/^\uFEFF/, ''));
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new Error(`Expected a profile JSON object in ${path}`);
  }
  return { path, data: data as Preset };
}

async function catalog(slicer: Slicer): Promise<IndexedPreset[]> {
  const roots = await Promise.all([
    installedRoot(slicer),
    ...(slicer === 'orca' ? [installedRoot('snapmaker')] : []),
  ]);
  const presets: IndexedPreset[] = [];
  for (const root of roots) {
    if (!root) continue;
    for (const vendor of await readdir(root, { withFileTypes: true })) {
      if (!vendor.isDirectory()) continue;
      for (const kind of ['machine', 'process', 'filament']) {
        const directory = join(root, vendor.name, kind);
        const entries = await readdir(directory).catch(() => []);
        const loaded = await Promise.all(
          entries
            .filter((file) => file.endsWith('.json'))
            .map(async (file) => {
              try {
                return await readPreset(join(directory, file));
              } catch {
                return undefined;
              }
            })
        );
        for (const entry of loaded) if (entry?.data.type === kind) presets.push(entry);
      }
    }
  }
  return presets;
}

function lookup(presets: readonly IndexedPreset[], name: string, type: unknown, near?: string) {
  const matches = presets.filter((entry) => entry.data.name === name && entry.data.type === type);
  const nearby = matches.find((entry) => dirname(entry.path) === near);
  if (nearby) return nearby;
  if (matches.length === 1) return matches[0];
  if (matches.length > 1)
    throw new Error(
      `Ambiguous ${String(type)} preset "${name}": ${matches.map(({ path }) => path).join(', ')}`
    );
  throw new Error(
    `Missing ${String(type)} preset "${name}". Install a slicer with the matching JSON presets or supply a resolved profile.`
  );
}

function flatten(
  preset: IndexedPreset,
  presets: readonly IndexedPreset[],
  active = new Set<string>()
): Preset {
  if (active.has(preset.path)) throw new Error(`Profile inheritance cycle at ${preset.path}`);
  active.add(preset.path);
  const { inherits, ...own } = preset.data;
  if (inherits === undefined || inherits === '') return own;
  if (typeof inherits !== 'string') throw new Error(`Invalid inherits in ${preset.path}`);
  const parent = lookup(presets, inherits, own.type, dirname(preset.path));
  return { ...flatten(parent, presets, active), ...own };
}

export async function listPrinters(slicer: Slicer) {
  return printerNames(await catalog(slicer));
}

function printerNames(presets: readonly IndexedPreset[]) {
  return presets
    .filter(
      ({ data }) =>
        data.type === 'machine' && data.instantiation === 'true' && typeof data.name === 'string'
    )
    .map(({ data, path }) => ({ name: String(data.name), path }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export class PresetSelectionError extends Error {
  readonly path: string;

  constructor(message: string, path: string) {
    super(message);
    this.path = path;
  }
}

export interface ResolvedProfiles {
  readonly profiles: readonly Preset[];
  readonly sources: readonly string[];
  readonly refreshNativePresets?: boolean;
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.map(String) : [];
}

export function profileSelectionIssue(
  { profiles: [machine, process, ...filaments] }: ResolvedProfiles,
  toolheads: readonly number[]
) {
  const nozzles = strings(machine.nozzle_diameter).length;
  const multiMaterial = ['1', 'true'].includes(String(machine.single_extruder_multi_material));
  if (nozzles > 0 && !multiMaterial && toolheads.some((tool) => tool > nozzles)) {
    return {
      path: 'input',
      message: `The plate uses toolheads ${toolheads.join(', ')}, but "${String(machine.name)}" supports ${nozzles}. Choose a multi-toolhead or multi-material printer with enough slots, or re-export the design using the available toolheads.`,
    };
  }

  const compatible = (preset: Preset) => {
    const printers = strings(preset.compatible_printers);
    return !printers.length || printers.includes(String(machine.name));
  };
  if (!compatible(process))
    return {
      path: '--process',
      message: `Process preset "${String(process.name)}" is incompatible with "${String(machine.name)}". Choose a process preset for that printer and nozzle.`,
    };
  const wrong = filaments.flatMap((filament, index) =>
    compatible(filament) ? [] : [`toolhead ${index + 1} ("${String(filament.name)}")`]
  );
  if (wrong.length)
    return {
      path: '--filaments',
      message: `Filament presets for ${wrong.join(', ')} are incompatible with "${String(machine.name)}". Choose presets for that printer and nozzle.`,
    };
  return undefined;
}

export async function resolveProfiles(
  slicer: Slicer,
  directory: string,
  selection: {
    readonly printer?: string;
    readonly process?: string;
    readonly filaments?: readonly string[];
  }
): Promise<ResolvedProfiles> {
  if (selection.printer) {
    const presets = await catalog(slicer);
    const names = [...new Set(printerNames(presets).map(({ name }) => name))];
    if (!names.includes(selection.printer))
      throw new PresetSelectionError(
        `Unknown printer "${selection.printer}". Available names: ${names.join(', ') || '(none installed)'}`,
        '--printer'
      );
    const printer = lookup(presets, selection.printer, 'machine');
    const machine = flatten(printer, presets);
    const vendor = dirname(dirname(printer.path));
    const processName = selection.process ?? machine.default_print_profile;
    const defaults = strings(machine.default_filament_profile);
    if (typeof processName !== 'string' || (!defaults.length && !selection.filaments)) {
      throw new Error(
        `Preset "${selection.printer}" needs an explicit --process and/or --filaments selection`
      );
    }
    const nozzles = strings(machine.nozzle_diameter).length;
    const filamentNames =
      selection.filaments ??
      Array.from(
        { length: Math.max(nozzles, defaults.length) },
        (_, i) => defaults[i] ?? defaults[0]
      );
    function select(name: string, kind: 'process' | 'filament', explicit: boolean) {
      try {
        return lookup(presets, name, kind, join(vendor, kind));
      } catch (error) {
        if (explicit && error instanceof Error)
          throw new PresetSelectionError(
            error.message,
            kind === 'process' ? '--process' : '--filaments'
          );
        throw error;
      }
    }
    const selected = [
      printer,
      select(processName, 'process', selection.process !== undefined),
      ...filamentNames.map((name) => select(name, 'filament', selection.filaments !== undefined)),
    ];
    return {
      profiles: selected.map((preset) => flatten(preset, presets)),
      sources: selected.map(({ path }) => path),
      refreshNativePresets: slicer === 'orca' && printer.path.includes('/Snapmaker_Orca/profiles/'),
    };
  }

  const names = [
    'machine.json',
    'process.json',
    ...(selection.filaments ?? Array<string>(4).fill('pla.json')),
  ];
  const paths = names.map((name) => resolve(directory, name));
  const selected = await Promise.all(paths.map(readPreset));
  const all = [...selected];
  if (selected.some(({ data }) => data.inherits)) {
    for (const entry of await readdir(directory)) {
      const path = join(directory, entry);
      if (entry.endsWith('.json') && !paths.includes(path)) all.push(await readPreset(path));
    }
    all.push(...(await catalog(slicer)));
  }
  return { profiles: selected.map((preset) => flatten(preset, all)), sources: paths };
}

export function effectiveConfig(source: string): ReadonlyMap<string, string> {
  const block =
    /(?:^|\r?\n); CONFIG_BLOCK_START\r?\n([\s\S]*)\r?\n; CONFIG_BLOCK_END(?:\r?\n|$)/.exec(
      source
    )?.[1];
  return new Map(
    (block ?? '').split(/\r?\n/).flatMap((line) => {
      const match = /^; (\w+) = (.*)$/.exec(line);
      return match ? [[match[1], match[2]]] : [];
    })
  );
}

export function profileMismatches(
  source: string,
  [machine, process, ...filaments]: readonly Preset[]
): string[] {
  const fields = effectiveConfig(source);
  const single = (key: string, value: unknown) =>
    [key, typeof value === 'string' ? value : ''] as const;
  const vector = (key: string, value: unknown, separator: string) =>
    [key, strings(value).join(separator)] as const;
  const expected = [
    single('printer_model', machine.printer_model),
    single('printer_settings_id', machine.name),
    single('print_settings_id', process.name),
    single('layer_height', process.layer_height),
    single('gcode_flavor', machine.gcode_flavor),
    vector('nozzle_diameter', machine.nozzle_diameter, ','),
    vector('printable_area', machine.printable_area, ','),
    single('printable_height', machine.printable_height),
    ['filament_type', filaments.map((preset) => strings(preset.filament_type)[0] ?? '').join(';')],
    [
      'filament_settings_id',
      filaments.map((preset) => (typeof preset.name === 'string' ? preset.name : '')).join(';'),
    ],
  ];
  return expected.flatMap(([key, value]) => {
    const actual = fields.get(key);
    const normalize = (input: string) =>
      key === 'filament_settings_id' ? input.replaceAll('"', '') : input;
    return value && actual && normalize(actual) === value
      ? []
      : [
          `${key}: expected ${JSON.stringify(value) || '(empty)'}, got ${actual === undefined ? '(missing)' : JSON.stringify(actual)}`,
        ];
  });
}
