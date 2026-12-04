// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { build3MFMultiPartBuffer } from '@/features/generation/export/threemfMultiPart';
import type { ThreeMFPart, ThreeMFPiece } from '@/features/generation/export/threemfMultiPart';

type Vec3 = readonly [number, number, number];

function box(name: string, extruder: number, lo: Vec3, hi: Vec3): ThreeMFPart {
  const [x0, y0, z0] = lo;
  const [x1, y1, z1] = hi;
  const corners: Vec3[] = [
    [x0, y0, z0],
    [x1, y0, z0],
    [x1, y1, z0],
    [x0, y1, z0],
    [x0, y0, z1],
    [x1, y0, z1],
    [x1, y1, z1],
    [x0, y1, z1],
  ];
  const faces: readonly (readonly [number, number, number, Vec3])[] = [
    [0, 2, 1, [0, 0, -1]],
    [0, 3, 2, [0, 0, -1]],
    [4, 5, 6, [0, 0, 1]],
    [4, 6, 7, [0, 0, 1]],
    [0, 1, 5, [0, -1, 0]],
    [0, 5, 4, [0, -1, 0]],
    [1, 2, 6, [1, 0, 0]],
    [1, 6, 5, [1, 0, 0]],
    [2, 3, 7, [0, 1, 0]],
    [2, 7, 6, [0, 1, 0]],
    [3, 0, 4, [-1, 0, 0]],
    [3, 4, 7, [-1, 0, 0]],
  ];
  const vertices: number[] = [];
  const normals: number[] = [];
  for (const [a, b, c, normal] of faces) {
    for (const index of [a, b, c]) {
      vertices.push(...corners[index]);
      normals.push(...normal);
    }
  }
  return {
    name,
    extruder,
    vertices: new Float32Array(vertices),
    normals: new Float32Array(normals),
  };
}

/** A miniature cover: four inlay strips, the slab above them, and a page block on top. */
function coupon(name = 'cover coupon'): ThreeMFPiece {
  return {
    name,
    parts: [
      box('cover slab', 1, [0, 0, 0.6], [60, 40, 4]),
      box('inlay strip 1', 1, [0, 0, 0], [15, 40, 0.6]),
      box('inlay strip 2', 2, [15, 0, 0], [30, 40, 0.6]),
      box('inlay strip 3', 3, [30, 0, 0], [45, 40, 0.6]),
      box('inlay strip 4', 4, [45, 0, 0], [60, 40, 0.6]),
      box('page block', 2, [2, 2, 4], [58, 38, 8]),
    ],
  };
}

function read(buffer: Uint8Array): {
  files: readonly string[];
  model: string;
  settings: string;
} {
  const files = unzipSync(buffer);
  return {
    files: Object.keys(files),
    model: strFromU8(files['3D/3dmodel.model']),
    settings: strFromU8(files['Metadata/model_settings.config']),
  };
}

function attributes(xml: string, pattern: RegExp): string[] {
  return [...xml.matchAll(pattern)].map((match) => match[1]);
}

function itemTransforms(model: string): { objectId: number; x: number; y: number; z: number }[] {
  return [...model.matchAll(/<item objectid="(\d+)" transform="([^"]+)"/g)].map((match) => {
    const numbers = match[2].split(' ').map(Number);
    return { objectId: Number(match[1]), x: numbers[9], y: numbers[10], z: numbers[11] };
  });
}

function partExtruders(settings: string): { id: number; name: string; extruder: number }[] {
  return [
    ...settings.matchAll(
      /<part id="(\d+)" subtype="normal_part">\s*<metadata key="name" value="([^"]*)"\/>[\s\S]*?<metadata key="extruder" value="(\d+)"\/>\s*<\/part>/g
    ),
  ].map((match) => ({ id: Number(match[1]), name: match[2], extruder: Number(match[3]) }));
}

function firstLayerSequences(
  settings: string
): { plate: number; sequence: string | undefined; objectIds: number[] }[] {
  return [...settings.matchAll(/<plate>([\s\S]*?)<\/plate>/g)].map((match) => ({
    plate: Number(attributes(match[1], /key="plater_id" value="(\d+)"/g)[0]),
    sequence: attributes(match[1], /key="first_layer_print_sequence" value="([^"]*)"/g)[0],
    objectIds: attributes(match[1], /key="object_id" value="(\d+)"/g).map(Number),
  }));
}

describe('build3MFMultiPartBuffer', () => {
  it('writes a piece as one object built from a component per part', () => {
    const { model } = read(build3MFMultiPartBuffer([coupon()], { name: 'coupon' }));

    const meshObjects = attributes(
      model,
      /<object id="(\d+)" type="model" name="[^"]*">\s*<mesh>/g
    );
    expect(meshObjects).toEqual(['1', '2', '3', '4', '5', '6']);

    const parent = /<object id="(\d+)" type="model" name="cover coupon">\s*<components>/.exec(
      model
    );
    expect(parent?.[1]).toBe('7');
    expect(attributes(model, /<component objectid="(\d+)" \/>/g)).toEqual(meshObjects);

    expect(itemTransforms(model).map((item) => item.objectId)).toEqual([7]);
  });

  it('centers the combined extents on the selected bed while keeping pieces apart', () => {
    const second = { name: 'spine', parts: [box('spine', 2, [75, 10, 0], [100, 50, 4])] };
    const { model } = read(
      build3MFMultiPartBuffer([coupon(), second], {
        name: 'U1',
        bedCenter: { x: 135, y: 135 },
      })
    );
    expect(itemTransforms(model)).toEqual([
      { objectId: 7, x: 85, y: 110, z: 0 },
      { objectId: 9, x: 85, y: 110, z: 0 },
    ]);
  });

  it('names the filament of every part in model_settings.config', () => {
    const { settings } = read(build3MFMultiPartBuffer([coupon()], { name: 'coupon' }));

    expect(partExtruders(settings)).toEqual([
      { id: 1, name: 'cover slab', extruder: 1 },
      { id: 2, name: 'inlay strip 1', extruder: 1 },
      { id: 3, name: 'inlay strip 2', extruder: 2 },
      { id: 4, name: 'inlay strip 3', extruder: 3 },
      { id: 5, name: 'inlay strip 4', extruder: 4 },
      { id: 6, name: 'page block', extruder: 2 },
    ]);
    expect(settings).toMatch(
      /<object id="7">\s*<metadata key="name" value="cover coupon"\/>\s*<metadata key="extruder" value="1"\/>/
    );
  });

  it('ships no project config and no paint codes by default', () => {
    const { files, model } = read(build3MFMultiPartBuffer([coupon()], { name: 'coupon' }));

    expect(files).not.toContain('Metadata/project_settings.config');
    expect(model).not.toContain('paint_color');
    expect(model).not.toContain('BambuStudio');
  });

  it('paints every triangle with its part filament when asked', () => {
    const { model } = read(
      build3MFMultiPartBuffer([coupon()], { name: 'coupon', paintParts: true })
    );

    const codes = attributes(model, /paint_color="([^"]*)"/g);
    const count = (code: string): number => codes.filter((c) => c === code).length;
    expect(codes).toHaveLength(72);
    expect(count('4')).toBe(24);
    expect(count('8')).toBe(24);
    expect(count('0C')).toBe(12);
    expect(count('1C')).toBe(12);
  });

  it('seats the piece on the bed and keeps its parts in their built positions', () => {
    const lifted: ThreeMFPiece = {
      name: 'lifted',
      parts: [box('lower', 1, [10, 10, 5], [30, 30, 6]), box('upper', 2, [10, 10, 6], [30, 30, 9])],
    };
    const { model } = read(build3MFMultiPartBuffer([lifted], { name: 'lifted' }));

    expect(itemTransforms(model)).toEqual([{ objectId: 3, x: 108, y: 108, z: -5 }]);
    expect(model).toContain('<vertex x="10" y="10" z="6" />');
  });

  it('places each piece on its plate and lists it there by the piece id', () => {
    const pieces: ThreeMFPiece[] = [
      { ...coupon('base'), placement: { plate: 0, x: 100, y: 120 } },
      { ...coupon('lid'), placement: { plate: 1, x: 424, y: 120 } },
    ];
    const { model, settings } = read(build3MFMultiPartBuffer(pieces, { name: 'two plates' }));

    expect(itemTransforms(model)).toEqual([
      { objectId: 7, x: 70, y: 100, z: 0 },
      { objectId: 14, x: 394, y: 100, z: 0 },
    ]);
    const plates = [
      ...settings.matchAll(
        /<plate>\s*<metadata key="plater_id" value="(\d+)"\/>[\s\S]*?<metadata key="object_id" value="(\d+)"\/>[\s\S]*?<\/plate>/g
      ),
    ].map((match) => [Number(match[1]), Number(match[2])]);
    expect(plates).toEqual([
      [1, 7],
      [2, 14],
    ]);
    expect(partExtruders(settings).map((part) => part.id)).toEqual([
      1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 13,
    ]);
  });

  it('writes no plate entry for an unplaced export with no plate setting', () => {
    const { settings } = read(build3MFMultiPartBuffer([coupon()], { name: 'plain' }));
    expect(settings).not.toContain('<plate>');
  });

  it('carries the first layer order on a first-plate entry, leaving the pieces where they were', () => {
    const pieces = [coupon('base'), coupon('lid')];
    const plain = read(build3MFMultiPartBuffer(pieces, { name: 'ordered' }));
    const ordered = read(
      build3MFMultiPartBuffer(pieces, { name: 'ordered', firstLayerOrder: [2, 3, 4, 1] })
    );

    expect(ordered.model).toBe(plain.model);
    expect(firstLayerSequences(ordered.settings)).toEqual([
      { plate: 1, sequence: '2 3 4 1', objectIds: [7, 14] },
    ]);
    expect(ordered.files).not.toContain('Metadata/project_settings.config');
  });

  it('gives every plate of a placed export the same first layer order', () => {
    const pieces: ThreeMFPiece[] = [
      { ...coupon('base'), placement: { plate: 0, x: 100, y: 120 } },
      { ...coupon('lid'), placement: { plate: 1, x: 424, y: 120 } },
    ];
    const { settings } = read(
      build3MFMultiPartBuffer(pieces, { name: 'two plates', firstLayerOrder: [4, 3, 2, 1] })
    );

    expect(firstLayerSequences(settings)).toEqual([
      { plate: 1, sequence: '4 3 2 1', objectIds: [7] },
      { plate: 2, sequence: '4 3 2 1', objectIds: [14] },
    ]);
  });

  it('fills the order out to every filament number, keeping the last filament last', () => {
    const piece: ThreeMFPiece = {
      name: 'two of five',
      parts: [box('cover', 2, [0, 0, 0], [10, 10, 2]), box('ink', 5, [2, 2, 0], [4, 4, 0.6])],
    };
    const { settings } = read(
      build3MFMultiPartBuffer([piece], { name: 'sparse', firstLayerOrder: [5, 2] })
    );

    expect(firstLayerSequences(settings).map((plate) => plate.sequence)).toEqual(['1 3 4 5 2']);
  });

  it.each([
    [[2, 3, 4], /leaves out filament 1, used by "cover slab"/],
    [[2, 3, 4, 1, 2], /repeats a filament/],
    [[2, 3, 4, 1, 0], /filament 0, outside 1 to 16/],
    [[2, 3, 4, 1, 17], /filament 17, outside 1 to 16/],
    [[2, 3, 4, 1, 2.5], /filament 2.5, outside 1 to 16/],
    [[], /leaves out filament 1/],
  ])('rejects the first layer order %j', (firstLayerOrder, message) => {
    expect(() => build3MFMultiPartBuffer([coupon()], { name: 'bad', firstLayerOrder })).toThrow(
      message
    );
  });

  it('escapes names in both files', () => {
    const piece: ThreeMFPiece = {
      name: 'Tom & "Jerry"',
      parts: [box('<spine>', 1, [0, 0, 0], [1, 1, 1])],
    };
    const { model, settings } = read(build3MFMultiPartBuffer([piece], { name: 'names' }));

    expect(model).toContain('name="Tom &amp; &quot;Jerry&quot;"');
    expect(model).toContain('name="&lt;spine&gt;"');
    expect(settings).toContain('value="Tom &amp; &quot;Jerry&quot;"');
    expect(settings).toContain('value="&lt;spine&gt;"');
  });

  it.each([0, 17, 1.5, Number.NaN])('rejects extruder %s', (extruder) => {
    const piece: ThreeMFPiece = {
      name: 'bad',
      parts: [box('part', extruder, [0, 0, 0], [1, 1, 1])],
    };
    expect(() => build3MFMultiPartBuffer([piece], { name: 'bad' })).toThrow(/outside 1 to 16/);
  });

  it('rejects an export with no pieces and a piece with no parts', () => {
    expect(() => build3MFMultiPartBuffer([], { name: 'empty' })).toThrow(/no pieces/);
    expect(() =>
      build3MFMultiPartBuffer([{ name: 'hollow', parts: [] }], { name: 'empty' })
    ).toThrow(/has no parts/);
  });
});
