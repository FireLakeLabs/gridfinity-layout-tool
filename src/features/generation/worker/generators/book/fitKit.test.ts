// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cylinder, getBounds } from 'brepjs';
import { strFromU8, unzipSync } from 'fflate';
import {
  BOOK_FIT_LATCH_LADDER_MM,
  BOOK_FIT_MAGNET_BORE_LADDER_MM,
  BOOK_FIT_PIN_BORE_LADDER_MM,
  BOOK_HINGE_AXIS_Z_MM,
  BOOK_HINGE_PIN_DIAMETER_MM,
  BOOK_MAGNET_POCKET_EXTRA_DEPTH_MM,
  BOOK_MAGNET_SIZES,
  bookInlayDepthMm,
} from '@/shared/constants/bookFit';
import { loadTestFonts } from '@/test/loadTestFonts';
import { build3MFMultiPartBuffer } from '../../../export/threemfMultiPart';
import { initBrepjs } from '../__kernel-tests__/wasmInit';
import {
  exportMeshStats,
  sharedVolumeMm3,
  surfaceStats,
  volumeMm3,
} from '../__kernel-tests__/solidProbes';
import { disposeBookPieces } from './bookMesh';
import { buildBookFitKit, exportBookFitKit } from './fitKit';
import type { BookFitBody, BookFitPiece } from './fitKitTypes';
import { boxBetween } from './solids';

const TOUCH_MM3 = 1e-4;

function onlyBody(piece: BookFitPiece | undefined): BookFitBody {
  if (!piece || piece.bodies.length !== 1) throw new Error('expected a one-body piece');
  return piece.bodies[0];
}

function extentOf(piece: BookFitPiece): { x0: number; x1: number; y0: number; y1: number } {
  const all = piece.bodies.map((body) => getBounds(body.solid));
  return {
    x0: Math.min(...all.map((b) => b.xMin)),
    x1: Math.max(...all.map((b) => b.xMax)),
    y0: Math.min(...all.map((b) => b.yMin)),
    y1: Math.max(...all.map((b) => b.yMax)),
  };
}

/**
 * The cover keeps the slab's whole top face, so its bounds are the slab's. The
 * kernel pads a bounding box by its tolerance, which is worth about 0.001 mm³ here.
 */
function slabVolume(strip: BookFitPiece): number {
  const b = getBounds(strip.bodies[0].solid);
  return (b.xMax - b.xMin) * (b.yMax - b.yMin) * (b.zMax - b.zMin);
}

function bodiesVolume(strip: BookFitPiece): number {
  return strip.bodies.reduce((sum, body) => sum + volumeMm3(body.solid), 0);
}

beforeAll(async () => {
  await initBrepjs();
}, 60000);

describe('book fit kit', () => {
  // First, while no font is registered: a kit whose labels dropped out would
  // still be watertight, so every check below would pass on unreadable parts.
  it('refuses to build without its fonts', () => {
    expect(() => buildBookFitKit('mechanical')).toThrow(/font is not loaded/);
    expect(() => buildBookFitKit('color')).toThrow(/font is not loaded/);
  });

  describe('mechanical kit', () => {
    let kit: BookFitPiece[];
    const piece = (name: string): BookFitPiece | undefined => kit.find((p) => p.name === name);

    beforeAll(async () => {
      await loadTestFonts(['jetbrains-mono', 'atkinson', 'atkinson-bold']);
      kit = buildBookFitKit('mechanical');
    }, 120000);
    afterAll(() => {
      disposeBookPieces(kit);
    });

    it('holds the two leaves of a hinge for every pin bore, and the magnet bores', () => {
      expect(kit.map((p) => p.name)).toEqual([
        ...BOOK_FIT_PIN_BORE_LADDER_MM.flatMap((extra) => [
          `Hinge ${extra.toFixed(2)} cover leaf`,
          `Hinge ${extra.toFixed(2)} spine leaf`,
        ]),
        'Magnet bores',
        ...BOOK_FIT_LATCH_LADDER_MM.flatMap((clearance) => [
          `Latch ${clearance.toFixed(2)} spring`,
          `Latch ${clearance.toFixed(2)} catch`,
        ]),
      ]);
      expect(kit.flatMap((p) => p.bodies).every((body) => body.toolhead === 1)).toBe(true);
    });

    it('rests every body on the bed as a closed, outward-wound solid', () => {
      for (const body of kit.flatMap((p) => p.bodies)) {
        expect(getBounds(body.solid).zMin, body.name).toBeCloseTo(0, 6);
        const stats = exportMeshStats(body.solid);
        expect(stats.hasNonFinite, body.name).toBe(false);
        expect(stats.boundaryEdges, body.name).toBe(0);
        expect(stats.nonManifoldEdges, body.name).toBe(0);
        expect(stats.misorientedEdges, body.name).toBe(0);
        expect(stats.signedVolumeMm3, body.name).toBeGreaterThan(0);
        expect(stats.signedVolumeMm3 / volumeMm3(body.solid), body.name).toBeCloseTo(1, 2);
      }
    });

    it('lays the pieces out apart, on a plate a small printer can hold', () => {
      const extents = kit.map(extentOf);
      for (let i = 0; i < extents.length; i++) {
        for (let j = i + 1; j < extents.length; j++) {
          const [a, b] = [extents[i], extents[j]];
          const apartX = Math.max(a.x0 - b.x1, b.x0 - a.x1);
          const apartY = Math.max(a.y0 - b.y1, b.y0 - a.y1);
          expect(Math.max(apartX, apartY), `${kit[i].name} / ${kit[j].name}`).toBeGreaterThan(3.9);
        }
      }
      expect(
        Math.max(...extents.map((e) => e.x1)) - Math.min(...extents.map((e) => e.x0))
      ).toBeLessThan(150);
      expect(
        Math.max(...extents.map((e) => e.y1)) - Math.min(...extents.map((e) => e.y0))
      ).toBeLessThan(150);
    });

    it('bores each hinge for its pin, and marks both leaves with the bore they carry', () => {
      for (const extraMm of BOOK_FIT_PIN_BORE_LADDER_MM) {
        const tag = extraMm.toFixed(2);
        const bore = BOOK_HINGE_PIN_DIAMETER_MM + extraMm;
        for (const owner of ['cover', 'spine'] as const) {
          const leaf = onlyBody(piece(`Hinge ${tag} ${owner} leaf`)).solid;
          const b = getBounds(leaf);
          // A slice just under the top face, over the part of the leaf the label
          // is on. Engraving is the only thing that can take material out of it.
          const skin = boxBetween([b.xMax - 11, b.yMin + 3, 3.5], [b.xMax - 1.5, b.yMax - 3, 3.9]);
          // A knuckle's flat stands the axis height from the axis.
          const rod = (diameterMm: number, from: number, to: number): number => {
            const solid = cylinder(diameterMm / 2, to - from, {
              at: [b.xMin + BOOK_HINGE_AXIS_Z_MM, from, BOOK_HINGE_AXIS_Z_MM],
              axis: [0, 1, 0],
            });
            try {
              return sharedVolumeMm3(leaf, solid);
            } finally {
              solid.delete();
            }
          };
          try {
            expect(volumeMm3(skin) - sharedVolumeMm3(leaf, skin), tag).toBeGreaterThan(1);
          } finally {
            skin.delete();
          }
          // The middle third is the spine's knuckle and a plain bore in either leaf.
          const third = (b.yMax - b.yMin) / 3;
          const span = [b.yMin + third + 1, b.yMax - third - 1] as const;
          expect(rod(bore - 0.04, ...span), `${tag} ${owner}`).toBeLessThan(TOUCH_MM3);
          if (owner === 'spine') {
            expect(rod(bore + 0.3, ...span), tag).toBeGreaterThan(0.5);
          }
        }
      }
    });

    it('bores a pocket for every magnet at every size step', () => {
      const block = onlyBody(piece('Magnet bores')).solid;
      const bounds = getBounds(block);
      const blank = (bounds.xMax - bounds.xMin) * (bounds.yMax - bounds.yMin) * bounds.zMax;
      const bores = BOOK_MAGNET_SIZES.reduce(
        (sum, magnet) =>
          sum +
          BOOK_FIT_MAGNET_BORE_LADDER_MM.reduce(
            (row, delta) =>
              row +
              Math.PI *
                ((magnet.diameterMm + delta) / 2) ** 2 *
                (magnet.heightMm + BOOK_MAGNET_POCKET_EXTRA_DEPTH_MM),
            0
          ),
        0
      );
      const labels = blank - volumeMm3(block) - bores;
      expect(labels).toBeGreaterThan(5);
      expect(labels).toBeLessThan(120);
    });
  });

  describe('color strip', () => {
    let strip: BookFitPiece;
    const inlay = bookInlayDepthMm();

    beforeAll(async () => {
      await loadTestFonts(['jetbrains-mono', 'atkinson', 'atkinson-bold']);
      [strip] = buildBookFitKit('color');
    }, 120000);
    afterAll(() => {
      disposeBookPieces([strip]);
    });

    it('is one piece on four toolheads, the cover first', () => {
      expect(strip.bodies.map((b) => [b.name, b.toolhead])).toEqual([
        ['Cover', 1],
        ['Ink 2', 2],
        ['Ink 3', 3],
        ['Ink 4', 4],
      ]);
    });

    it('keeps every ink in the first three layers of the bed face', () => {
      const [cover, ...inks] = strip.bodies;
      expect(getBounds(cover.solid).zMin).toBeCloseTo(0, 6);
      expect(getBounds(cover.solid).zMax).toBeCloseTo(2, 6);
      for (const ink of inks) {
        expect(getBounds(ink.solid).zMin, ink.name).toBeCloseTo(0, 6);
        expect(getBounds(ink.solid).zMax, ink.name).toBeCloseTo(inlay, 6);
      }
    });

    it('fills the slab exactly, with no body inside another', () => {
      expect(bodiesVolume(strip)).toBeCloseTo(slabVolume(strip), 2);
      for (let i = 0; i < strip.bodies.length; i++) {
        for (let j = i + 1; j < strip.bodies.length; j++) {
          expect(
            sharedVolumeMm3(strip.bodies[i].solid, strip.bodies[j].solid),
            `${strip.bodies[i].name} / ${strip.bodies[j].name}`
          ).toBeLessThan(TOUCH_MM3);
        }
      }
    });

    it('is mirrored, and still closed and wound outward', () => {
      for (const body of strip.bodies) {
        const bounds = getBounds(body.solid);
        expect(bounds.xMax, body.name).toBeLessThanOrEqual(1e-6);
        const stats = exportMeshStats(body.solid);
        expect(stats.boundaryEdges, body.name).toBe(0);
        expect(stats.nonManifoldEdges, body.name).toBe(0);
        expect(stats.misorientedEdges, body.name).toBe(0);
        expect(stats.signedVolumeMm3 / volumeMm3(body.solid), body.name).toBeCloseTo(1, 2);
      }
    });

    it("makes the inlay three of the slicer's own layers deep", () => {
      const [thin] = buildBookFitKit('color', { firstLayerMm: 0.2, layerMm: 0.16 });
      try {
        for (const ink of thin.bodies.slice(1)) {
          expect(getBounds(ink.solid).zMax, ink.name).toBeCloseTo(0.52, 6);
        }
        expect(bodiesVolume(thin)).toBeCloseTo(slabVolume(thin), 2);
      } finally {
        disposeBookPieces([thin]);
      }
    });

    it('refuses an inlay as deep as the strip', () => {
      expect(() => buildBookFitKit('color', { firstLayerMm: 1, layerMm: 0.6 })).toThrow(
        /does not fit the strip/
      );
    });
  });

  describe('export', () => {
    beforeAll(async () => {
      await loadTestFonts(['jetbrains-mono', 'atkinson', 'atkinson-bold']);
    }, 60000);

    it.each([
      [
        'mechanical',
        'book_fit_kit_mechanical',
        1 + 2 * (BOOK_FIT_PIN_BORE_LADDER_MM.length + BOOK_FIT_LATCH_LADDER_MM.length),
        [1],
        undefined,
      ],
      ['color', 'book_fit_kit_color', 1, [1, 2, 3, 4], [2, 3, 4, 1]],
    ] as const)(
      'writes the %s kit as one plate of pieces',
      (kind, fileName, pieces, toolheads, order) => {
        const kit = exportBookFitKit(kind);
        expect(kit.firstLayerOrder).toEqual(order);
        expect(kit.fileName).toBe(fileName);
        expect(kit.pieces).toHaveLength(pieces);
        const parts = kit.pieces.flatMap((p) => p.parts);
        expect([...new Set(parts.map((part) => part.extruder))].sort()).toEqual([...toolheads]);
        for (const part of parts) {
          expect(part.vertices.length, part.name).toBeGreaterThan(0);
          expect(part.vertices.length % 9, part.name).toBe(0);
          expect(part.normals.length, part.name).toBe(part.vertices.length);
          // The file's own triangles, which is the surface a slicer gets.
          const stats = surfaceStats(part.vertices);
          expect(stats.hasNonFinite, part.name).toBe(false);
          expect(stats.boundaryEdges, part.name).toBe(0);
          expect(stats.nonManifoldEdges, part.name).toBe(0);
          expect(stats.misorientedEdges, part.name).toBe(0);
          expect(stats.signedVolumeMm3, part.name).toBeGreaterThan(0);
        }
        expect(kit.pieces.every((p) => p.placement === undefined)).toBe(true);
        const file = build3MFMultiPartBuffer(kit.pieces, {
          name: fileName,
          firstLayerOrder: kit.firstLayerOrder,
        });
        expect(file.byteLength).toBeGreaterThan(1000);
      }
    );

    it('prints the inks of the color strip before its cover on the first layer', () => {
      const kit = exportBookFitKit('color');
      const cover = kit.pieces[0].parts.find((part) => part.name === 'Cover');
      expect(kit.firstLayerOrder?.at(-1)).toBe(cover?.extruder);

      const file = build3MFMultiPartBuffer(kit.pieces, {
        name: kit.fileName,
        firstLayerOrder: kit.firstLayerOrder,
      });
      const settings = strFromU8(unzipSync(file)['Metadata/model_settings.config']);
      expect(settings).toContain('<metadata key="first_layer_print_sequence" value="2 3 4 1"/>');
    });
  });
});
