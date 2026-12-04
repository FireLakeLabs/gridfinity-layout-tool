// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isValid } from 'brepjs';
import { strFromU8, unzipSync } from 'fflate';
import { buildBookPlateFiles } from '@/features/generation/export/bookExport';
import { bookItemStructure } from '@/shared/items/book/descriptor';
import { DEFAULT_BOOK_STRUCTURE } from '@/shared/types/book';
import { listBookBodies } from '@/shared/utils/bookBodies';
import { planBookInlays } from '@/shared/utils/bookInlays';
import { joinBookParts, splitBookMesh } from '@/shared/utils/bookMesh';
import { resolveBookPlan } from '@/shared/utils/bookPlan';
import { bookPartBounds } from '@/shared/utils/bookView';
import { planBookPlates } from '@/shared/utils/bookPlates';
import { loadTestFonts } from '@/test/loadTestFonts';
import { exportMeshStats, sharedVolumeMm3, volumeMm3 } from '../__kernel-tests__/solidProbes';
import { initBrepjs } from '../__kernel-tests__/wasmInit';
import { getTypeMeasurer } from '../textBuilder';
import { buildBookBox, disposeBookBox } from './bookBox';
import type { BookBox } from './bookBox';
import { exportBook } from './bookGenerator';
import { meshBookSolid } from './bookMesh';

const defaults = DEFAULT_BOOK_STRUCTURE;
const structure = bookItemStructure({
  toolheads: { ...defaults.toolheads, author: 4 },
  text: {
    title: { text: 'Workshop', capHeightMm: 8 },
    author: { text: 'Tools', capHeightMm: 6 },
    spineText: { text: 'Workshop', capHeightMm: 6 },
  },
});
const plan = resolveBookPlan(structure);
let decorated: BookBox;
let blank: BookBox;

beforeAll(async () => {
  await initBrepjs();
  await loadTestFonts(['atkinson', 'atkinson-bold', 'source-serif']);
  decorated = buildBookBox(plan);
  blank = buildBookBox(plan, true);
}, 120_000);

afterAll(() => {
  if (decorated) disposeBookBox(decorated);
  if (blank) disposeBookBox(blank);
});

describe('book lettering', () => {
  it('refuses undersized, oversized and unsupported lettering in the same plan the panel reads', () => {
    const invalid = resolveBookPlan({
      text: {
        title: { text: 'Book', capHeightMm: 5 },
        author: { text: 'W'.repeat(70), capHeightMm: 6 },
        spineText: { text: '🏠', capHeightMm: 6 },
      },
    });
    expect(planBookInlays(invalid, getTypeMeasurer()).issues).toEqual({
      title: 'capHeight',
      author: 'fit',
      spineText: 'glyphs',
    });
    expect(() => buildBookBox(invalid)).toThrow(/unprintable/);
  });

  it('refuses a thin stroke even when the requested cap height is valid', () => {
    const thin = resolveBookPlan({
      text: { ...defaults.text, title: { text: 'Q', capHeightMm: 6 } },
    });
    expect(planBookInlays(thin, getTypeMeasurer()).issues).toEqual({ title: { glyph: 'Q' } });
  });

  it('measures the volume separator by diameter while still rejecting serif hairlines', () => {
    const structure = {
      volume: '2',
      text: {
        ...defaults.text,
        spineText: { text: 'Atlas', font: 'atkinson-bold', capHeightMm: 6 },
      },
    } as const;
    expect(planBookInlays(resolveBookPlan(structure), getTypeMeasurer()).issues).toEqual({});
    const serif = resolveBookPlan({
      text: { ...defaults.text, title: { text: 'A', font: 'source-serif', capHeightMm: 7.5 } },
    });
    expect(planBookInlays(serif, getTypeMeasurer()).issues).toEqual({ title: { glyph: 'A' } });
  });

  it('keeps every glyph body flush and closed and the cut hosts valid', () => {
    expect(decorated.bodies).toHaveLength(8);
    for (const body of decorated.bodies) {
      expect(isValid(body.solid), body.name).toBe(true);
      expect(exportMeshStats(body.solid), body.name).toMatchObject({
        boundaryEdges: 0,
        misorientedEdges: 0,
        nonManifoldEdges: 0,
        hasNonFinite: false,
      });
      expect(volumeMm3(body.solid), body.name).toBeGreaterThan(0);
    }
    for (const { solid } of decorated.bodies.slice(5)) {
      const bounds = bookPartBounds(meshBookSolid(solid));
      expect(bounds.min[2]).toBeCloseTo(0, 6);
      expect(bounds.max[2]).toBeCloseTo(plan.inlayDepthMm, 6);
    }
  });

  it('fills precisely the volume removed from each host', () => {
    for (const id of ['lid', 'spine'] as const) {
      const bodies = decorated.pieces[id].bodies;
      const host = bodies[0].solid;
      const original = blank.pieces[id].bodies[0].solid;
      const inks = bodies.slice(id === 'lid' ? 2 : 1);
      const removed = volumeMm3(original) - volumeMm3(host);
      expect(removed).toBeGreaterThan(10);
      expect(removed).toBeCloseTo(
        inks.reduce((sum, ink) => sum + volumeMm3(ink.solid), 0),
        3
      );
      for (const ink of inks) {
        expect(sharedVolumeMm3(original, ink.solid)).toBeCloseTo(volumeMm3(ink.solid), 3);
        expect(sharedVolumeMm3(host, ink.solid)).toBeCloseTo(0, 5);
      }
    }
  }, 40_000);

  it('writes every body with its assigned toolhead and the first-layer order', () => {
    const bodies = listBookBodies(structure);
    const parts = splitBookMesh(
      joinBookParts(decorated.bodies.map((b) => meshBookSolid(b.solid))),
      bodies.length
    );
    if (!parts) throw new Error('Missing book parts');
    const [file] = buildBookPlateFiles(plan, parts, planBookPlates(plan, { x: 270, y: 270 }));
    const entries = unzipSync(file.data);
    const settings = strFromU8(entries['Metadata/model_settings.config']);
    const model = strFromU8(entries['3D/3dmodel.model']);
    expect(model.match(/<component /g)).toHaveLength(8);
    expect(model).not.toMatch(/paint_color|BambuStudio/);
    expect(entries['Metadata/project_settings.config']).toBeUndefined();
    for (const [name, extruder] of [
      ['Title', 3],
      ['Author', 4],
      ['Spine text', 3],
      ['Page block', 2],
    ]) {
      expect(settings).toMatch(
        new RegExp(
          `name" value="${name}"[^<]*<metadata[^<]*<metadata key="extruder" value="${extruder}"`
        )
      );
    }
    expect(settings).toContain('key="first_layer_print_sequence" value="2 3 4 1"');
  });

  it('exports the same three solid pieces in STL and STEP as the blank book', async () => {
    for (const format of ['stl', 'step'] as const) {
      const result = await exportBook(structure, format);
      if (format === 'stl') {
        expect(Object.keys(unzipSync(new Uint8Array(result.data)))).toEqual([
          'book_box_2x3_4u_base.stl',
          'book_box_2x3_4u_spine.stl',
          'book_box_2x3_4u_lid.stl',
        ]);
      } else {
        const step = new TextDecoder().decode(result.data);
        expect(step).toMatch(/^ISO-10303-21/);
        expect(step.match(/MANIFOLD_SOLID_BREP/g)).toHaveLength(3);
      }
    }
  }, 40_000);
});
