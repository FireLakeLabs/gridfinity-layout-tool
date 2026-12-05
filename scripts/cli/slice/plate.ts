import { strFromU8, unzipSync } from 'fflate';
import { FILAMENT_PAINT_CODES } from '@/features/generation/export/threemfColor';

type Footprint = readonly [number, number, number, number];

function union(bounds: readonly Footprint[]): Footprint {
  return bounds.reduce<Footprint>(
    ([left, bottom, right, top], [x0, y0, x1, y1]) => [
      Math.min(left, x0),
      Math.min(bottom, y0),
      Math.max(right, x1),
      Math.max(top, y1),
    ],
    [Infinity, Infinity, -Infinity, -Infinity]
  );
}

function translate(bounds: Footprint, attributes: string): Footprint | undefined {
  const matrix = /\btransform="([^"]+)"/.exec(attributes)?.[1]?.trim().split(/\s+/).map(Number);
  if (!matrix) return bounds;
  if (matrix.length !== 12 || matrix.slice(0, 9).join(' ') !== '1 0 0 0 1 0 0 0 1') return;
  return [
    bounds[0] + matrix[9],
    bounds[1] + matrix[10],
    bounds[2] + matrix[9],
    bounds[3] + matrix[10],
  ];
}

function objectId(attributes: string): string {
  return /\bobjectid="(\d+)"/.exec(attributes)?.[1] ?? '';
}

function footprints(model: string, items: readonly RegExpMatchArray[]): Footprint[] | undefined {
  const resources = new Map<string, Footprint>();
  for (const [, id, body] of model.matchAll(/<object\s+id="(\d+)"[^>]*>([\s\S]*?)<\/object>/g)) {
    const bounds: Footprint[] = [];
    for (const [, x, y] of body.matchAll(/<vertex\s+x="([^"]+)"\s+y="([^"]+)"/g)) {
      bounds.push([Number(x), Number(y), Number(x), Number(y)]);
    }
    for (const [, attrs] of body.matchAll(/<component\b([^>]*)>/g)) {
      const part = resources.get(objectId(attrs));
      const shifted = part && translate(part, attrs);
      if (!shifted) return;
      bounds.push(shifted);
    }
    if (bounds.length) resources.set(id, union(bounds));
  }
  const results = [];
  for (const [, attrs] of items) {
    const part = resources.get(objectId(attrs));
    const shifted = part && translate(part, attrs);
    if (!shifted?.every(Number.isFinite)) return;
    results.push(shifted);
  }
  return results;
}

export function placementMismatches(gcode: string, plate: ReturnType<typeof readPlate>): string[] {
  const footprints = plate.footprints;
  // Klipper's object polygons expose the slicer's effective XY placements.
  const actual = [...gcode.matchAll(/^EXCLUDE_OBJECT_DEFINE .+ POLYGON=(\[.*\])/gm)].map(
    ([, polygon]) =>
      union(
        [...polygon.matchAll(/\[(-?[\d.]+),\s*(-?[\d.]+)\]/g)].map(
          ([, x, y]) => [Number(x), Number(y), Number(x), Number(y)] as const
        )
      )
  );
  if (!actual.length || !footprints) return [];
  const same = (expected: Footprint, printed: Footprint) =>
    expected.every((value, axis) => Math.abs(value - printed[axis]) <= 0.5);
  const remaining = [...actual];
  for (const expected of footprints) {
    const index = remaining.findIndex((printed) => same(expected, printed));
    if (index >= 0) remaining.splice(index, 1);
  }
  return actual.length === footprints.length && remaining.length === 0
    ? []
    : ['Sliced object footprints differ from the authored plate positions or sizes'];
}

export function readPlate(data: Uint8Array) {
  const entries = unzipSync(data, {
    filter: ({ name }) =>
      /^3D\/.*\.model$/i.test(name) || name === 'Metadata/model_settings.config',
  });
  const main = Object.entries(entries).find(([name]) => name === '3D/3dmodel.model')?.[1];
  if (!main) throw new Error('Expected the 3D/3dmodel.model entry from a Gridfinity plate');
  const model = strFromU8(main);
  const settings = strFromU8(entries['Metadata/model_settings.config'] ?? new Uint8Array());
  const items = [...model.matchAll(/<item\b([^>]*)>/g)].filter(
    ([, attrs]) => !/\bprintable="0"/.test(attrs)
  );
  if (!items.length) throw new Error('The 3MF has no printable build items');
  if ((settings.match(/<plate\b/g)?.length ?? 0) > 1) {
    throw new Error('Export and slice one 3MF plate at a time');
  }
  const toolheads = new Set<number>();
  const assigned = new Map(
    [...settings.matchAll(/<object\s+id="(\d+)"[^>]*>([\s\S]*?)<\/object>/g)].map(
      ([, id, object]) => [id, object]
    )
  );
  for (const [, attrs] of items) {
    const id = objectId(attrs);
    const object = assigned.get(id) ?? '';
    const parts = [...object.matchAll(/<part\b[^>]*>([\s\S]*?)<\/part>/g)].map(([, part]) => part);
    const parent = object.split('<part')[0];
    const tool = (xml: string) => /\bkey="extruder"\s+value="(\d+)"/.exec(xml)?.[1];
    for (const part of parts.length ? parts : [parent]) {
      const extruder = Number(tool(part) ?? tool(parent) ?? 1);
      if (!Number.isSafeInteger(extruder) || extruder < 1 || extruder > 16) {
        throw new Error(`Unsupported extruder assignment ${extruder}`);
      }
      toolheads.add(extruder);
    }
  }
  for (const [, code] of model.matchAll(/\bpaint_color="([^"]+)"/g)) {
    const tool = FILAMENT_PAINT_CODES.findIndex((candidate) => candidate === code);
    if (tool < 1) throw new Error(`Unsupported filament paint code ${code}`);
    toolheads.add(tool);
  }
  const book = model.includes('<metadata name="Title">Book box</metadata>');
  const inlays =
    book &&
    /key="name" value="(?:Title|Author|Spine text|Lettering \d+|Artwork \d+|Frame \d+|Corner guards \d+|Rule \d+)"/.test(
      settings
    );
  return {
    toolheads: [...toolheads].sort((a, b) => a - b),
    inlays,
    objectCount: items.length,
    footprints: book || /<plate\b/.test(settings) ? footprints(model, items) : undefined,
  };
}
