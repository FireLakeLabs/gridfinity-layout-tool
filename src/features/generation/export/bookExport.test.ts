import { describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { listBookBodies } from '@/shared/utils/bookBodies';
import { splitBookMesh } from '@/shared/utils/bookMesh';
import type { BookPartMesh } from '@/shared/utils/bookMesh';
import { resolveBookPlan } from '@/shared/utils/bookPlan';
import type { BookPlan } from '@/shared/utils/bookPlan';
import { planBookPlates } from '@/shared/utils/bookPlates';
import { buildBookProxyMesh } from '@/shared/utils/bookProxy';
import { bookPlatePieces, buildBookPlateFiles, packBookPlateFiles } from './bookExport';

const U1_BED = { x: 270, y: 270 };

function partsOf(plan: BookPlan): BookPartMesh[] {
  const parts = splitBookMesh(buildBookProxyMesh(plan), listBookBodies(plan.structure).length);
  if (!parts) throw new Error('the proxy did not split');
  return parts;
}

function extent(vertices: Float32Array, axis: number): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = axis; i < vertices.length; i += 3) {
    lo = Math.min(lo, vertices[i]);
    hi = Math.max(hi, vertices[i]);
  }
  return [lo, hi];
}

describe('bookPlatePieces', () => {
  it('writes each piece as one object of bodies, laid out as the plate is planned', () => {
    const plan = resolveBookPlan();
    const [plate] = planBookPlates(plan, U1_BED).plates;
    const pieces = bookPlatePieces(plan, partsOf(plan), plate);
    expect(pieces.map((piece) => piece.name)).toEqual(['Book base', 'Book spine', 'Book lid']);
    expect(pieces[0].parts.map((part) => part.name)).toEqual(['Back cover', 'Page block']);
    expect(pieces[1].parts.map((part) => part.name)).toEqual(['Spine']);
    expect(pieces[2].parts.map((part) => part.name)).toEqual(['Front cover', 'Lid panel']);
    expect(pieces.flatMap((piece) => piece.parts.map((part) => part.extruder))).toEqual([
      1, 2, 1, 1, 2,
    ]);

    const all = pieces.flatMap((piece) => piece.parts);
    const xs = all.map((part) => extent(part.vertices, 0));
    const zs = all.map((part) => extent(part.vertices, 2));
    expect(Math.min(...xs.map((x) => x[0]))).toBeCloseTo(-plate.sizeMm.x / 2, 4);
    expect(Math.max(...xs.map((x) => x[1]))).toBeCloseTo(plate.sizeMm.x / 2, 4);
    // Every piece prints with its outer face on the bed.
    expect(Math.min(...zs.map((z) => z[0]))).toBe(0);
    for (const piece of pieces) expect(extent(piece.parts[0].vertices, 2)[0]).toBe(0);
  });

  it('refuses a mesh that does not hold the book’s bodies', () => {
    const plan = resolveBookPlan();
    const [plate] = planBookPlates(plan, U1_BED).plates;
    expect(() => bookPlatePieces(plan, partsOf(plan).slice(1), plate)).toThrow(/5 bodies/);
  });
});

describe('buildBookPlateFiles', () => {
  it('writes one 3MF for a book that fits one plate, with no slicer project in it', () => {
    const plan = resolveBookPlan();
    const files = buildBookPlateFiles(plan, partsOf(plan), planBookPlates(plan, U1_BED));
    expect(files.map((file) => file.fileName)).toEqual(['book_box_2x3_4u.3mf']);
    const entries = unzipSync(files[0].data);
    expect(Object.keys(entries)).toContain('3D/3dmodel.model');
    expect(Object.keys(entries).some((name) => name.includes('project_settings'))).toBe(false);
    const model = strFromU8(entries['3D/3dmodel.model']);
    expect(model.match(/<component /g)).toHaveLength(5);
    expect(model).not.toContain('BambuStudio');
  });

  it('writes a file for each plate, named after the pieces on it', () => {
    const plan = resolveBookPlan({ columns: 3, rows: 4, heightUnits: 5 });
    const files = buildBookPlateFiles(plan, partsOf(plan), planBookPlates(plan, U1_BED));
    expect(files.map((file) => file.fileName)).toEqual([
      'book_box_3x4_5u_base.3mf',
      'book_box_3x4_5u_spine_lid.3mf',
    ]);
    const base = strFromU8(unzipSync(files[0].data)['3D/3dmodel.model']);
    expect(base.match(/<component /g)).toHaveLength(2);
    const spineAndLid = strFromU8(unzipSync(files[1].data)['3D/3dmodel.model']);
    expect(spineAndLid.match(/<component /g)).toHaveLength(3);
  });
});

describe('packBookPlateFiles', () => {
  it('hands a one-plate book over as its 3MF', () => {
    const plan = resolveBookPlan();
    const files = buildBookPlateFiles(plan, partsOf(plan), planBookPlates(plan, U1_BED));
    expect(packBookPlateFiles(plan, files)).toBe(files[0]);
  });

  it('zips the plates of a book that needs more than one', () => {
    const plan = resolveBookPlan({ columns: 3, rows: 4, heightUnits: 5 });
    const files = buildBookPlateFiles(plan, partsOf(plan), planBookPlates(plan, U1_BED));
    expect(files).toHaveLength(2);
    const packed = packBookPlateFiles(plan, files);
    expect(packed.fileName).toBe('book_box_3x4_5u_plates.zip');
    const entries = unzipSync(packed.data);
    expect(Object.keys(entries).sort()).toEqual(files.map((file) => file.fileName).sort());
    for (const file of files) expect(entries[file.fileName]).toEqual(file.data);
  });
});
