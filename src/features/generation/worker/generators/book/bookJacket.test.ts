// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isValid } from 'brepjs';
import { strFromU8, unzipSync } from 'fflate';
import { buildBookPlateFiles } from '@/features/generation/export/bookExport';
import { bookItemStructure } from '@/shared/items/book/descriptor';
import { bookFirstLayer } from '@/shared/utils/bookFirstLayer';
import { illustratedBookCover } from '@/shared/utils/bookIllustratedCover';
import { planBookInlays } from '@/shared/utils/bookInlays';
import { getTypeMeasurer } from '../textBuilder';
import { DEFAULT_BOOK_STRUCTURE } from '@/shared/types/book';
import type { BookJacket } from '@/shared/types/bookJacket';
import { joinBookParts, splitBookMesh } from '@/shared/utils/bookMesh';
import { resolveBookPlan } from '@/shared/utils/bookPlan';
import { planBookPlates } from '@/shared/utils/bookPlates';
import { loadTestFonts } from '@/test/loadTestFonts';
import { exportMeshStats, sharedVolumeMm3, volumeMm3 } from '../__kernel-tests__/solidProbes';
import { initBrepjs } from '../__kernel-tests__/wasmInit';
import { buildBookBox, disposeBookBox } from './bookBox';
import type { BookBox } from './bookBox';
import { exportBook } from './bookGenerator';
import { meshBookSolid } from './bookMesh';

const position = { x: 50, y: 50, turn: 0 } as const;
const jacket: BookJacket = {
  bands: 4,
  pageTexture: true,
  decorations: [
    { ...position, face: 'frontCover', kind: 'frame', scale: 100, toolhead: 4 },
    { ...position, face: 'backCover', kind: 'guards', scale: 100, toolhead: 4 },
    { ...position, face: 'frontCover', y: 70, kind: 'rule', scale: 40, toolhead: 3 },
    {
      ...position,
      face: 'frontCover',
      y: 29,
      kind: 'text',
      text: 'ATLAS',
      capHeightMm: 10,
      font: 'source-serif',
      toolhead: 3,
    },
    {
      ...position,
      face: 'backCover',
      kind: 'art',
      sizeMm: 20,
      toolhead: 3,
      regions: [
        {
          outer: [
            { x: 0, y: 0.5 },
            { x: 0.5, y: 0 },
            { x: 1, y: 0.5 },
            { x: 0.5, y: 1 },
          ],
          holes: [
            [
              { x: 0.3, y: 0.5 },
              { x: 0.5, y: 0.3 },
              { x: 0.7, y: 0.5 },
              { x: 0.5, y: 0.7 },
            ],
          ],
        },
      ],
    },
  ],
};
const structure = bookItemStructure({
  jacket,
  text: {
    ...DEFAULT_BOOK_STRUCTURE.text,
    spineText: { text: 'ATLAS', capHeightMm: 12, font: 'source-serif-italic' },
  },
});
const plan = resolveBookPlan(structure);
let decorated: BookBox;
let solid: BookBox;
let bare: BookBox;

beforeAll(async () => {
  await initBrepjs();
  await loadTestFonts(['source-serif', 'source-serif-italic', 'lilita-one']);
  decorated = buildBookBox(plan);
  solid = buildBookBox(plan, true);
  bare = buildBookBox(resolveBookPlan());
}, 120_000);

afterAll(() => {
  if (decorated) disposeBookBox(decorated);
  if (solid) disposeBookBox(solid);
  if (bare) disposeBookBox(bare);
});

describe('book jacket solids', () => {
  it('extrudes every ornament and cuts real support-free relief into the shell', () => {
    expect(decorated.bodies).toHaveLength(12);
    for (const body of decorated.bodies) {
      expect(isValid(body.solid), body.name).toBe(true);
      const stats = exportMeshStats(body.solid);
      expect(stats, body.name).toMatchObject({
        boundaryEdges: 0,
        misorientedEdges: 0,
        nonManifoldEdges: 0,
        hasNonFinite: false,
      });
      expect(stats.signedVolumeMm3, body.name).toBeGreaterThan(0);
    }
    expect(volumeMm3(bare.bodies[1].solid) - volumeMm3(solid.bodies[1].solid)).toBeGreaterThan(100);
    expect(volumeMm3(bare.bodies[4].solid) - volumeMm3(solid.bodies[4].solid)).toBeGreaterThan(20);
  });

  it('keeps all inks inside their hosts without overlapping other bodies', () => {
    for (const id of ['base', 'lid', 'spine'] as const) {
      const uncut = solid.pieces[id].bodies[0].solid;
      const [host, ...rest] = decorated.pieces[id].bodies;
      const inks = id === 'spine' ? rest : rest.slice(1);
      const volume = inks.reduce((sum, ink) => sum + volumeMm3(ink.solid), 0);
      expect(volumeMm3(uncut) - volumeMm3(host.solid)).toBeCloseTo(volume, 3);
      for (const ink of inks) expect(sharedVolumeMm3(host.solid, ink.solid)).toBeCloseTo(0, 5);
    }
  }, 70_000);

  it('fuses touching shell and inlay regions when they share a toolhead', () => {
    const oneTool = buildBookBox(
      resolveBookPlan({
        ...structure,
        toolheads: {
          backCover: 1,
          pageBlock: 1,
          spine: 1,
          frontCover: 1,
          lidPanel: 1,
          title: 1,
          author: 1,
          spineText: 1,
        },
        jacket: {
          ...jacket,
          bands: 1,
          decorations: jacket.decorations.map((layer) => ({ ...layer, toolhead: 1 })),
        },
      })
    );
    try {
      expect(oneTool.bodies).toHaveLength(3);
      for (const body of oneTool.bodies) {
        expect(isValid(body.solid), body.name).toBe(true);
        expect(exportMeshStats(body.solid), body.name).toMatchObject({
          boundaryEdges: 0,
          nonManifoldEdges: 0,
          misorientedEdges: 0,
        });
      }
    } finally {
      disposeBookBox(oneTool);
    }
  }, 30_000);

  it('exports the assigned art toolheads and preserves the relief in monochrome formats', async () => {
    const parts = splitBookMesh(
      joinBookParts(decorated.bodies.map((body) => meshBookSolid(body.solid))),
      12
    );
    if (!parts) throw new Error('Missing jacket bodies');
    const [file] = buildBookPlateFiles(plan, parts, planBookPlates(plan, { x: 270, y: 270 }));
    const settings = strFromU8(unzipSync(file.data)['Metadata/model_settings.config']);
    for (const [label, tool] of [
      ['Artwork 5', 3],
      ['Frame 1', 4],
      ['Raised bands', 4],
    ]) {
      expect(settings).toMatch(
        new RegExp(
          `name" value="${label}"[^<]*<metadata[^<]*<metadata key="extruder" value="${tool}"`
        )
      );
    }
    expect(settings).toContain('key="first_layer_print_sequence" value="2 3 4 1"');
    const stl = await exportBook(structure, 'stl');
    const plain = await exportBook(bookItemStructure({}), 'stl');
    expect(stl.data.byteLength).toBeGreaterThan(plain.data.byteLength);
    const step = new TextDecoder().decode((await exportBook(structure, 'step')).data);
    expect(step.match(/MANIFOLD_SOLID_BREP/g)).toHaveLength(3);
  }, 120_000);
});

it.each([
  ['frontCover', 4],
  ['backCover', 4],
  ['frontCover', 1],
] as const)(
  'partitions the %s panel, icon on tool %s and text at a shared inlay depth',
  (face, artworkTool) => {
    const panelPlan = resolveBookPlan({
      columns: 3,
      rows: 4,
      jacket: {
        pageTexture: false,
        bands: null,
        decorations: [
          {
            ...position,
            kind: 'panel',
            face,
            widthMm: 80,
            heightMm: 90,
            radiusMm: 9,
            outlineMm: 2,
            toolhead: 2,
            outlineToolhead: 3,
          },
          {
            ...position,
            kind: 'art',
            face,
            y: 44,
            toolhead: artworkTool,
            sizeMm: 24,
            regions: [
              {
                outer: [
                  { x: 0, y: 0 },
                  { x: 1, y: 0 },
                  { x: 1, y: 1 },
                  { x: 0, y: 1 },
                ],
                holes: [
                  [
                    { x: 0.3, y: 0.3 },
                    { x: 0.7, y: 0.3 },
                    { x: 0.7, y: 0.7 },
                    { x: 0.3, y: 0.7 },
                  ],
                ],
              },
            ],
          },
          {
            ...position,
            kind: 'text',
            face,
            y: 66,
            text: 'A',
            font: 'lilita-one',
            capHeightMm: 9,
            toolhead: 3,
          },
        ],
      },
    });
    const { inlays, issues } = planBookInlays(panelPlan, getTypeMeasurer());
    expect(issues).toEqual({});
    expect(inlays.filter(({ panelHost }) => panelHost === 'jacket:0')).toHaveLength(2);
    const piece = face === 'frontCover' ? 'lid' : 'base';
    const { order, conflict } = bookFirstLayer(panelPlan.structure, [piece], inlays);
    expect(conflict).toBe(false);
    expect(order?.indexOf(3)).toBeLessThan(order?.indexOf(1) ?? -1);
    expect(order?.indexOf(artworkTool)).toBeLessThan(order?.indexOf(2) ?? -1);
    const colored = buildBookBox(panelPlan);
    const plain = buildBookBox(panelPlan, true);
    try {
      const bodies = colored.pieces[piece].bodies;
      expect(bodies).toHaveLength(artworkTool === 1 ? 5 : 6);
      const volume = (items: typeof bodies) =>
        items.reduce((total, { solid }) => total + volumeMm3(solid), 0);
      expect(volume(bodies)).toBeCloseTo(volume(plain.pieces[piece].bodies), 3);
      for (const [index, body] of bodies.entries()) {
        expect(isValid(body.solid), body.name).toBe(true);
        expect(exportMeshStats(body.solid), body.name).toMatchObject({
          boundaryEdges: 0,
          nonManifoldEdges: 0,
          misorientedEdges: 0,
          hasNonFinite: false,
        });
        for (const previous of bodies.slice(0, index)) {
          expect(sharedVolumeMm3(body.solid, previous.solid), body.name).toBeCloseTo(0, 5);
        }
      }
    } finally {
      disposeBookBox(colored);
      disposeBookBox(plain);
    }
  },
  45_000
);

it.each([
  [2, 3, 4],
  [3, 4, 4],
  [3, 5, 6],
  [3, 4, 9],
])(
  'fits the illustrated title, both headers and artwork on a %sx%s %sU book',
  (columns, rows, heightUnits) => {
    const base = resolveBookPlan({ columns, rows, heightUnits });
    const measurer = getTypeMeasurer();
    const style = illustratedBookCover(base, measurer, {
      coverColor: '#286e74',
      title: 'Atlas',
      subtitle: 'Field Kit',
      regions: [
        {
          outer: [
            { x: 0.5, y: 0 },
            { x: 1, y: 0.5 },
            { x: 0.5, y: 1 },
            { x: 0, y: 0.5 },
          ],
          holes: [],
        },
      ],
    });
    const plan = resolveBookPlan({ ...base.structure, ...style });
    const { issues, inlays } = planBookInlays(plan, measurer);
    expect(issues).toEqual({});
    expect(inlays.filter(({ face }) => face === 'spine')).toHaveLength(2);
    expect(inlays.find(({ role }) => role === 'jacket:1')?.panelHost).toBe('jacket:0');
  }
);
