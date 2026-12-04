import { buildBookBinPlateFiles } from '@/features/generation/export/bookBinExport';
import { parseSTLBinary } from '@/shared/generation/stlParser';
import { isOk } from '@/core/result';
import { planFilledBookPlates } from '@/shared/utils/bookBinPlates';
import { BOOK_U1_BED } from '@/shared/utils/bookBinParams';
import { exportBin, getLastSolid } from '../binGenerator';
// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import {
  cylinder,
  getBounds,
  getSolids,
  importSTEP,
  isValid,
  mesh,
  translate,
  unwrap,
} from 'brepjs';
import type { Shape3D } from 'brepjs';
import type { MeshData } from '@/features/generation/bridge/types';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import {
  BOOK_HINGE_AXIS_Z_MM,
  BOOK_HINGE_KNUCKLE_RADIUS_MM,
  BOOK_HINGE_PIN_DIAMETER_MM,
  BOOK_HINGE_PIN_SEAT_END_DIAMETER_MM,
  BOOK_HINGE_PIN_SEAT_LENGTH_MM,
} from '@/shared/constants/bookFit';
import { BOOK_LID_PANEL_DEPTH_MM } from '@/shared/constants/bookShell';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import { bookItemStructure } from '@/shared/items/book/descriptor';
import { bookBinPosition, matchingBookBin } from '@/shared/utils/bookBinParams';
import { BOOK_BODY_NAMES as BOOK_BODY, listBookBodies } from '@/shared/utils/bookBodies';
import { splitBookMesh } from '@/shared/utils/bookMesh';
import { applyBookMove, lidInBookMove, spineInBookMove } from '@/shared/utils/bookMoves';
import type { BookMove } from '@/shared/utils/bookMoves';
import { resolveBookPlan } from '@/shared/utils/bookPlan';
import type { BookPlan } from '@/shared/utils/bookPlan';
import { seatDepth } from '../__kernel-tests__/binSeating';
import { boundingBox } from '../__kernel-tests__/meshAssertions';
import {
  exportMeshStats,
  sharedVolumeMm3,
  surfaceStats,
  volumeMm3,
} from '../__kernel-tests__/solidProbes';
import { getGenerateBin, initBrepjs } from '../__kernel-tests__/wasmInit';
import { EXPORT_ANGULAR_TOLERANCE_RAD, EXPORT_TOLERANCE } from '../utils/tolerances';
import {
  buildBookBox,
  disposeBookBox,
  fuseBookPiece,
  lidInBook,
  listBookPieces,
  meshBookBox,
  spineInBook,
} from './bookBox';
import type { BookBox } from './bookBox';
import { exportBook, generateBook } from './bookGenerator';
import { meshBookSolid } from './bookMesh';
import type { BookPiece } from './bookTypes';

const TOUCH_MM3 = 1e-3;

function body(piece: BookPiece, name: string): Shape3D {
  const found = piece.bodies.find((b) => b.name === name);
  if (!found) throw new Error(`no body named ${name}`);
  return found.solid;
}

/** Shared volume with a moved copy, which is deleted afterwards. */
function sharedWith(fixed: Shape3D, moved: Shape3D): number {
  try {
    return sharedVolumeMm3(fixed, moved);
  } finally {
    moved.delete();
  }
}

/** Several solids as one surface, for the column probes that take a mesh. */
function surfaceOf(solids: readonly Shape3D[]): MeshData {
  const vertices: number[] = [];
  const indices: number[] = [];
  for (const solid of solids) {
    const part = mesh(solid, {
      tolerance: EXPORT_TOLERANCE,
      angularTolerance: EXPORT_ANGULAR_TOLERANCE_RAD,
    });
    const offset = vertices.length / 3;
    for (const value of part.vertices) vertices.push(value);
    for (const index of part.triangles) indices.push(index + offset);
  }
  return {
    vertices: new Float32Array(vertices),
    normals: new Float32Array(vertices.length),
    indices: new Uint32Array(indices),
    edgeVertices: new Float32Array(0),
    triangleCount: indices.length / 3,
  };
}

/** A mesh's bounds after a move, as the preview would place it. */
function movedBounds(vertices: Float32Array, move: BookMove): number[] {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < vertices.length; i += 3) {
    const p = applyBookMove(move, [vertices[i], vertices[i + 1], vertices[i + 2]]);
    for (const axis of [0, 1, 2]) {
      lo[axis] = Math.min(lo[axis], p[axis]);
      hi[axis] = Math.max(hi[axis], p[axis]);
    }
  }
  return [...lo, ...hi];
}

function kernelBounds(solid: Shape3D): number[] {
  const b = getBounds(solid);
  return [b.xMin, b.yMin, b.zMin, b.xMax, b.yMax, b.zMax];
}

beforeAll(async () => {
  await initBrepjs();
}, 60000);

const BARREL_TOP = BOOK_HINGE_AXIS_Z_MM + BOOK_HINGE_KNUCKLE_RADIUS_MM;

describe('book box, 2x3 cells and 4U', () => {
  let plan: BookPlan;
  let box: BookBox;
  let backCover: Shape3D;
  let pageBlock: Shape3D;
  let frontCover: Shape3D;
  let lidPanel: Shape3D;
  let spine: Shape3D;
  /** The spine and the lid where they stand in the closed book. */
  let spineStood: Shape3D;
  let lidClosed: Shape3D;

  beforeAll(() => {
    plan = resolveBookPlan();
    box = buildBookBox(plan);
    backCover = body(box.pieces.base, BOOK_BODY.backCover);
    pageBlock = body(box.pieces.base, BOOK_BODY.pageBlock);
    frontCover = body(box.pieces.lid, BOOK_BODY.frontCover);
    lidPanel = body(box.pieces.lid, BOOK_BODY.lidPanel);
    spine = body(box.pieces.spine, BOOK_BODY.spine);
    spineStood = spineInBook(plan, spine);
    lidClosed = lidInBook(plan, frontCover);
  }, 120000);
  afterAll(() => {
    spineStood.delete();
    lidClosed.delete();
    disposeBookBox(box);
  });

  it('prints as three pieces: the base, the spine and the lid', () => {
    expect(listBookPieces(box).map((piece) => piece.name)).toEqual([
      'Book base',
      'Book spine',
      'Book lid',
    ]);
    expect(listBookPieces(box).map((piece) => piece.bodies.length)).toEqual([2, 1, 2]);
  });

  it('builds every body closed and wound outward', () => {
    for (const { name, solid } of box.bodies) {
      const stats = exportMeshStats(solid);
      expect(stats, name).toMatchObject({
        boundaryEdges: 0,
        nonManifoldEdges: 0,
        misorientedEdges: 0,
        hasNonFinite: false,
      });
      const exact = volumeMm3(solid);
      expect(exact, name).toBeGreaterThan(0);
      // Curved faces mesh as chords, so the two volumes differ a little.
      expect(Math.abs(stats.signedVolumeMm3 - exact) / exact, name).toBeLessThan(1e-3);
    }
  });

  it('builds the base to the plan, standing on the bed', () => {
    // The kernel pads the bounds of a solid with curved faces by a few microns.
    const cover = getBounds(backCover);
    expect(cover.xMin).toBeCloseTo(plan.cover.xMin, 1);
    expect(cover.xMax).toBeCloseTo(plan.cover.xMax, 1);
    expect(cover.yMin).toBeCloseTo(plan.cover.yMin, 1);
    expect(cover.yMax).toBeCloseTo(plan.cover.yMax, 1);
    expect(cover.zMin).toBeCloseTo(0, 1);
    // Its knuckles stand above the slab.
    expect(cover.zMax).toBeCloseTo(BARREL_TOP, 1);

    const block = getBounds(pageBlock);
    expect(block.xMin).toBeCloseTo(plan.pageBlock.xMin, 1);
    expect(block.xMax).toBeCloseTo(plan.pageBlock.xMax, 1);
    expect(block.yMin).toBeCloseTo(plan.pageBlock.yMin, 1);
    expect(block.yMax).toBeCloseTo(plan.pageBlock.yMax, 1);
    expect(block.zMin).toBeCloseTo(plan.coverThicknessMm, 1);
    expect(block.zMax).toBeCloseTo(plan.z.wallTop, 1);
    expect(sharedVolumeMm3(backCover, pageBlock)).toBeLessThan(TOUCH_MM3);
  });

  it('prints the lid and the spine flat, outer face down, about the lid’s hinge', () => {
    const lid = getBounds(frontCover);
    expect(lid.xMin).toBeCloseTo(-BOOK_HINGE_AXIS_Z_MM, 1);
    expect(lid.xMax).toBeCloseTo(plan.coverLeafMm, 1);
    expect(lid.yMin).toBeCloseTo(-plan.cover.yMax, 1);
    expect(lid.yMax).toBeCloseTo(-plan.cover.yMin, 1);
    expect(lid.zMin).toBeCloseTo(0, 1);
    expect(lid.zMax).toBeCloseTo(BARREL_TOP, 1);

    const panel = getBounds(lidPanel);
    expect(panel.zMin).toBeCloseTo(plan.coverThicknessMm, 1);
    expect(panel.zMax).toBeCloseTo(plan.coverThicknessMm + BOOK_LID_PANEL_DEPTH_MM, 1);
    expect(sharedVolumeMm3(frontCover, lidPanel)).toBeLessThan(TOUCH_MM3);

    const leaf = getBounds(spine);
    expect(leaf.xMin).toBeCloseTo(-plan.spineSpanMm - BOOK_HINGE_AXIS_Z_MM, 1);
    expect(leaf.xMax).toBeCloseTo(BOOK_HINGE_AXIS_Z_MM, 1);
    expect(leaf.yMin).toBeCloseTo(-plan.cover.yMax, 1);
    expect(leaf.yMax).toBeCloseTo(-plan.cover.yMin, 1);
    expect(leaf.zMin).toBeCloseTo(0, 1);
    expect(leaf.zMax).toBeCloseTo(BARREL_TOP, 1);
  });

  it('closes into the planned outside size, the spine flush with both covers', () => {
    const lid = getBounds(lidClosed);
    const stood = getBounds(spineStood);
    const base = getBounds(backCover);
    expect(lid.zMax).toBeCloseTo(plan.z.top, 1);
    expect(lid.zMin).toBeCloseTo(plan.z.top - BARREL_TOP, 1);
    for (const cover of [lid, base]) {
      expect(cover.xMin).toBeCloseTo(plan.cover.xMin, 1);
      expect(cover.xMax).toBeCloseTo(plan.cover.xMax, 1);
      expect(cover.yMin).toBeCloseTo(plan.cover.yMin, 1);
      expect(cover.yMax).toBeCloseTo(plan.cover.yMax, 1);
    }
    expect(stood.xMin).toBeCloseTo(plan.cover.xMin, 1);
    expect(stood.xMax).toBeCloseTo(plan.cover.xMin + BARREL_TOP, 1);
    expect(stood.zMin).toBeCloseTo(0, 1);
    expect(stood.zMax).toBeCloseTo(plan.z.top, 1);
    expect(stood.yMin).toBeCloseTo(plan.cover.yMin, 1);
    expect(stood.yMax).toBeCloseTo(plan.cover.yMax, 1);
    expect(plan.closedSizeMm.x).toBeCloseTo(lid.xMax - stood.xMin, 1);
  });

  it('stands the spine between the covers, meshed with both and touching neither', () => {
    expect(sharedVolumeMm3(spineStood, pageBlock)).toBeLessThan(TOUCH_MM3);
    expect(sharedVolumeMm3(spineStood, backCover)).toBeLessThan(TOUCH_MM3);
    expect(sharedVolumeMm3(spineStood, lidClosed)).toBeLessThan(TOUCH_MM3);
    // Slid along the hinges by more than the gap, its knuckles meet each cover's.
    const slide = plan.hinge.knuckleGapMm + 0.5;
    const count = (plan.hinge.knuckleLengths.length - 1) / 2;
    for (const cover of [backCover, lidClosed]) {
      expect(sharedWith(cover, translate(spineStood, [0, slide, 0]))).toBeGreaterThan(count);
    }
    // Pulled off sideways it stays hooked: its knuckles wrap each cover's axis.
    const pin = BOOK_HINGE_PIN_DIAMETER_MM;
    for (const axisZ of [plan.hinge.backAxisZ, plan.hinge.frontAxisZ]) {
      const rod = cylinder(pin / 2, 10, {
        at: [plan.hinge.axisX, -5, axisZ],
        axis: [0, 1, 0],
      });
      try {
        expect(sharedWith(rod, translate(spineStood, [-1, 0, 0]))).toBeGreaterThan(0.5);
      } finally {
        rod.delete();
      }
    }
  });

  it('lines the bores up, so a pin pushed in at the head runs to its seat at the tail', () => {
    const { axisX, backAxisZ, frontAxisZ } = plan.hinge;
    const { yMin, yMax } = plan.cover;
    const rod = (diameterMm: number, axisZ: number, from: number, to: number): Shape3D =>
      cylinder(diameterMm / 2, to - from, { at: [axisX, from, axisZ], axis: [0, 1, 0] });
    for (const [axisZ, cover] of [
      [backAxisZ, backCover],
      [frontAxisZ, lidClosed],
    ] as const) {
      const pin = BOOK_HINGE_PIN_DIAMETER_MM;
      const seated = rod(pin, axisZ, yMin + BOOK_HINGE_PIN_SEAT_LENGTH_MM, yMax + 1);
      const through = rod(pin, axisZ, yMin - 1, yMax + 1);
      const wire = rod(BOOK_HINGE_PIN_SEAT_END_DIAMETER_MM - 0.1, axisZ, yMin - 1, yMax + 1);
      try {
        expect(sharedVolumeMm3(cover, seated)).toBeLessThan(TOUCH_MM3);
        expect(sharedVolumeMm3(spineStood, seated)).toBeLessThan(TOUCH_MM3);
        // The last knuckle narrows to a seat the pin wedges in.
        expect(sharedVolumeMm3(cover, through)).toBeGreaterThan(1);
        // A wire from the tail reaches the pin to push it back out.
        expect(sharedVolumeMm3(cover, wire)).toBeLessThan(TOUCH_MM3);
      } finally {
        seated.delete();
        through.delete();
        wire.delete();
      }
    }
  });

  it('closes the lid onto the walls with nothing in the way', () => {
    const panel = lidInBook(plan, lidPanel);
    try {
      for (const closed of [lidClosed, panel]) {
        expect(sharedVolumeMm3(closed, pageBlock)).toBeLessThan(TOUCH_MM3);
        expect(sharedVolumeMm3(closed, backCover)).toBeLessThan(TOUCH_MM3);
        expect(sharedVolumeMm3(closed, spineStood)).toBeLessThan(TOUCH_MM3);
      }
      // A panel a millimetre out of place would be in the fore-edge wall.
      expect(sharedWith(pageBlock, translate(panel, [1, 0, 0]))).toBeGreaterThan(1);
      const bounds = getBounds(panel);
      expect(bounds.zMin).toBeCloseTo(plan.z.panelBottom, 6);
      expect(bounds.zMax).toBeCloseTo(plan.z.wallTop, 6);
      // Inside the walls by the lid clearance, all round.
      expect(bounds.xMin - plan.interior.xMin).toBeCloseTo(plan.fit.lidClearanceMm, 6);
      expect(plan.interior.xMax - bounds.xMax).toBeCloseTo(plan.fit.lidClearanceMm, 6);
      expect(bounds.yMin - plan.interior.yMin).toBeCloseTo(plan.fit.lidClearanceMm, 6);
      expect(plan.interior.yMax - bounds.yMax).toBeCloseTo(plan.fit.lidClearanceMm, 6);
    } finally {
      panel.delete();
    }
  });

  it('stands the lid in line with the spine a quarter turn from closed', () => {
    const lid = lidInBook(plan, frontCover, 90);
    try {
      const bounds = getBounds(lid);
      expect(bounds.xMin).toBeCloseTo(plan.cover.xMin, 1);
      expect(bounds.xMax).toBeCloseTo(plan.cover.xMin + BARREL_TOP, 1);
      expect(bounds.zMin).toBeCloseTo(plan.hinge.frontAxisZ - BOOK_HINGE_AXIS_Z_MM, 1);
      expect(bounds.zMax).toBeCloseTo(plan.hinge.frontAxisZ + plan.coverLeafMm, 1);
    } finally {
      lid.delete();
    }
  });

  it('swings from shut to flat open without any piece touching another', () => {
    // Close steps near shut, where the panel's far edge passes the fore-edge wall.
    const angles = [0.5, 1, 1.5, 2, 2.5];
    for (let deg = 5; deg <= 180; deg += 5) angles.push(deg);
    for (const deg of angles) {
      const leaned = spineInBook(plan, spine, deg);
      try {
        expect(sharedVolumeMm3(leaned, pageBlock), `spine, page block at ${deg}`).toBeLessThan(
          TOUCH_MM3
        );
        expect(sharedVolumeMm3(leaned, backCover), `spine, back cover at ${deg}`).toBeLessThan(
          TOUCH_MM3
        );
        for (const part of [frontCover, lidPanel]) {
          const turned = lidInBook(plan, part, deg);
          try {
            expect(sharedVolumeMm3(turned, pageBlock), `page block at ${deg}`).toBeLessThan(
              TOUCH_MM3
            );
            expect(sharedVolumeMm3(turned, leaned), `spine at ${deg}`).toBeLessThan(TOUCH_MM3);
            expect(sharedVolumeMm3(turned, backCover), `back cover at ${deg}`).toBeLessThan(
              TOUCH_MM3
            );
          } finally {
            turned.delete();
          }
        }
      } finally {
        leaned.delete();
      }
    }
  }, 480000);

  it('lies flat open with the spine and the lid on the table beside the base', () => {
    const flatSpine = spineInBook(plan, spine, 180);
    const flatLid = lidInBook(plan, frontCover, 180);
    try {
      const leaf = getBounds(flatSpine);
      const lid = getBounds(flatLid);
      for (const bounds of [leaf, lid]) {
        expect(bounds.zMin).toBeCloseTo(0, 1);
        expect(bounds.zMax).toBeCloseTo(BARREL_TOP, 1);
      }
      expect(leaf.xMax).toBeCloseTo(plan.hinge.axisX + BOOK_HINGE_AXIS_Z_MM, 1);
      expect(lid.xMax).toBeCloseTo(leaf.xMin + 2 * BOOK_HINGE_AXIS_Z_MM, 1);
      expect(lid.xMin).toBeCloseTo(plan.hinge.axisX - plan.spineSpanMm - plan.coverLeafMm, 1);
    } finally {
      flatSpine.delete();
      flatLid.delete();
    }
  });

  it('bores each magnet pair on one line, with a magnet clear in both pockets', () => {
    const { size, pocketDepthMm, centers } = plan.magnets;
    for (const center of centers) {
      const pair = cylinder(size.diameterMm / 2, 2 * pocketDepthMm - 0.2, {
        at: [center.x, center.y, plan.z.wallTop - pocketDepthMm + 0.1],
        axis: [0, 0, 1],
      });
      try {
        expect(sharedVolumeMm3(pair, pageBlock)).toBeLessThan(TOUCH_MM3);
        expect(sharedVolumeMm3(pair, lidClosed)).toBeLessThan(TOUCH_MM3);
      } finally {
        pair.delete();
      }
    }
  });

  it.each([
    ['one cell', 1, 1],
    ['the whole grid', 2, 3],
  ])(
    'drops a real %s bin onto the pocket floor, a pad gap under the lid',
    (_label, width, depth) => {
      const { heightUnits } = plan.structure;
      const bin = getGenerateBin()(
        { ...DEFAULT_BIN_PARAMS, width, depth, height: heightUnits },
        undefined,
        false
      );
      const base = surfaceOf([backCover, pageBlock]);
      const cell = GRIDFINITY_SPEC.GRID_SIZE;
      const place = {
        dx: plan.grid.xMin + (width * cell) / 2,
        dy: plan.grid.yMin + (depth * cell) / 2,
      };
      // The probe starts the bin on the base's highest face, the wall top.
      const seat = seatDepth(bin, base, place);
      expect(seat.mm).toBeCloseTo(plan.z.wallTop - plan.z.pocketFloor, 1);

      const bounds = boundingBox(bin.vertices);
      const binTop = plan.z.pocketFloor + (bounds.maxZ - bounds.minZ);
      expect(binTop).toBeCloseTo(plan.z.binTop, 2);
      expect(plan.z.panelBottom - binTop).toBeCloseTo(plan.fit.padGapMm, 2);
    },
    120000
  );
});

describe('book pocket options', () => {
  it.each([
    { halfPockets: false, binMagnets: true, width: 1, depth: 1 },
    { halfPockets: true, binMagnets: false, width: 1, depth: 1.5, halfSockets: true },
    { halfPockets: true, binMagnets: true, width: 1, depth: 1.5 },
    { halfPockets: true, binMagnets: true, width: 0.5, depth: 0.5 },
  ])(
    'seats a $width × $depth bin in half pockets $halfPockets with magnets $binMagnets',
    ({ width, depth, halfSockets, ...options }) => {
      const plan = resolveBookPlan({ columns: 1, rows: 2, ...options });
      const box = buildBookBox(plan);
      try {
        const cover = body(box.pieces.base, BOOK_BODY.backCover);
        const pageBlock = body(box.pieces.base, BOOK_BODY.pageBlock);
        const slot = {
          id: 'bin',
          x: 0,
          y: options.halfPockets ? 0.5 : 0,
          width,
          depth,
          height: plan.structure.heightUnits,
          label: '',
          toolhead: 2 as const,
        };
        const matching = matchingBookBin(plan, slot);
        const params = halfSockets
          ? {
              ...matching,
              width,
              depth,
              gridUnitMm: GRIDFINITY_SPEC.GRID_SIZE,
              base: { ...matching.base, halfSockets },
            }
          : matching;
        const bin = getGenerateBin()(params, undefined, true);
        const binSolid = getLastSolid();
        if (!binSolid) throw new Error('Missing bin solid');
        expect(isValid(binSolid)).toBe(true);
        expect(isValid(cover)).toBe(true);
        expect(isValid(pageBlock)).toBe(true);
        const base = surfaceOf([cover, pageBlock]);
        const cell = GRIDFINITY_SPEC.GRID_SIZE;
        const [dx, dy] = bookBinPosition(plan, slot);
        const placed = { dx, dy };
        expect(seatDepth(bin, base, placed).mm).toBeCloseTo(plan.z.wallTop - plan.z.pocketFloor, 1);
        const bounds = boundingBox(bin.vertices);
        expect(plan.z.panelBottom - plan.z.pocketFloor - bounds.maxZ).toBeCloseTo(
          plan.fit.padGapMm,
          2
        );
        for (const solid of [cover, pageBlock]) {
          expect(exportMeshStats(solid)).toMatchObject({
            boundaryEdges: 0,
            nonManifoldEdges: 0,
            misorientedEdges: 0,
            hasNonFinite: false,
          });
        }
        expect(surfaceStats(bin.vertices, bin.indices)).toMatchObject({
          boundaryEdges: 0,
          nonManifoldEdges: 0,
          misorientedEdges: 0,
          hasNonFinite: false,
        });
        for (const { x, y } of plan.binMagnets.centers) {
          const bore = cylinder(
            plan.binMagnets.boreDiameterMm / 2 - 0.01,
            plan.binMagnets.pocketDepthMm,
            {
              at: [x, y, plan.z.pocketFloor - plan.binMagnets.pocketDepthMm],
              axis: [0, 0, 1],
            }
          );
          expect(sharedWith(cover, bore)).toBeLessThan(TOUCH_MM3);

          const rx = x - placed.dx;
          const ry = y - placed.dy;
          if (Math.abs(rx) < (width * cell) / 2 && Math.abs(ry) < (depth * cell) / 2) {
            const mate = cylinder(3, 2, { at: [rx, ry, 0], axis: [0, 0, 1] });
            expect(sharedWith(binSolid, mate)).toBeLessThan(TOUCH_MM3);
          }
        }
      } finally {
        disposeBookBox(box);
      }
    },
    120_000
  );
});

describe('book box in the designer', () => {
  const plan = resolveBookPlan();
  const bodyCount = listBookBodies(plan.structure).length;

  it('travels as one mesh that splits back into closed bodies', () => {
    const joined = meshBookBox(plan);
    expect(joined.faceGroups).toHaveLength(bodyCount);
    const parts = splitBookMesh(joined, bodyCount);
    expect(parts).toHaveLength(bodyCount);
    const box = buildBookBox(plan);
    try {
      parts?.forEach((part, index) => {
        const { name, solid } = box.bodies[index];
        const stats = surfaceStats(part.vertices, part.indices);
        expect(stats, name).toMatchObject({
          boundaryEdges: 0,
          nonManifoldEdges: 0,
          misorientedEdges: 0,
          hasNonFinite: false,
        });
        const exact = volumeMm3(solid);
        expect(Math.abs(stats.signedVolumeMm3 - exact) / exact, name).toBeLessThan(1e-3);
      });
    } finally {
      disposeBookBox(box);
    }
  }, 120000);

  it('poses a mesh where the kernel poses the solid', () => {
    const box = buildBookBox(plan);
    const frontCover = body(box.pieces.lid, BOOK_BODY.frontCover);
    const spine = body(box.pieces.spine, BOOK_BODY.spine);
    try {
      const cases: (readonly [Shape3D, Shape3D, BookMove])[] = [0, 60, 90, 135, 180].flatMap(
        (deg) => [
          [spine, spineInBook(plan, spine, deg), spineInBookMove(plan, deg)] as const,
          [frontCover, lidInBook(plan, frontCover, deg), lidInBookMove(plan, deg)] as const,
        ]
      );
      for (const [printed, posed, move] of cases) {
        try {
          const expected = kernelBounds(posed);
          movedBounds(meshBookSolid(printed).vertices, move).forEach((value, i) => {
            // The kernel pads curved bounds by microns, and a chord cuts a corner arc short.
            expect(value).toBeCloseTo(expected[i], 1);
          });
        } finally {
          posed.delete();
        }
      }
    } finally {
      disposeBookBox(box);
    }
  }, 120000);

  it('fuses each piece without losing or doubling plastic', () => {
    const box = buildBookBox(plan);
    try {
      for (const piece of listBookPieces(box)) {
        const fused = fuseBookPiece(piece);
        try {
          const sum = piece.bodies.reduce((total, b) => total + volumeMm3(b.solid), 0);
          expect(Math.abs(volumeMm3(fused) - sum) / sum, piece.name).toBeLessThan(1e-6);
          expect(exportMeshStats(fused), piece.name).toMatchObject({
            boundaryEdges: 0,
            nonManifoldEdges: 0,
            misorientedEdges: 0,
          });
        } finally {
          fused.delete();
        }
      }
    } finally {
      disposeBookBox(box);
    }
  }, 120000);

  it('generates the mesh the preview draws', () => {
    const stages: string[] = [];
    const meshData = generateBook(bookItemStructure(plan.structure), (stage) => stages.push(stage));
    expect(stages).toContain('base');
    expect(meshData.triangleCount).toBeGreaterThan(1000);
    expect(meshData.indices).toHaveLength(meshData.triangleCount * 3);
    expect(meshData.faceGroups).toHaveLength(bodyCount);
    expect(meshData.vertices.every((value) => Number.isFinite(value))).toBe(true);
    expect(meshData.normals).toHaveLength(meshData.vertices.length);
  }, 120000);

  it('exports all filled plates as valid STL and STEP and assigns bin toolheads in 3MF', async () => {
    const first = {
      id: 'one',
      x: 0,
      y: 0,
      width: 0.5,
      depth: 1,
      height: 4,
      label: 'Small bin',
      toolhead: 4,
    } as const;
    const structure = bookItemStructure({
      columns: 1,
      rows: 1,
      halfPockets: true,
      binMagnets: true,
      bins: [first, { ...first, id: 'two', x: 0.5, label: 'Second bin' }],
    });
    const filled = resolveBookPlan(structure);
    const layout = planFilledBookPlates(filled, BOOK_U1_BED);
    const stl = await exportBook(structure, 'stl');
    const stlFiles = unzipSync(new Uint8Array(stl.data));
    expect(Object.keys(stlFiles)).toHaveLength(2);
    for (const data of Object.values(stlFiles)) {
      const parsed = parseSTLBinary(new Uint8Array(data).buffer);
      if (!isOk(parsed)) throw new Error('Could not parse plate STL');
      expect(surfaceStats(parsed.value.vertices)).toMatchObject({
        boundaryEdges: 0,
        nonManifoldEdges: 0,
        misorientedEdges: 0,
      });
    }
    const step = await exportBook(structure, 'step');
    const stepFiles = Object.values(unzipSync(new Uint8Array(step.data)));
    for (const [index, data] of stepFiles.entries()) {
      const part = unwrap(await importSTEP(new Blob([new Uint8Array(data)])));
      const solids = getSolids(part);
      try {
        expect(solids).toHaveLength(index === 0 ? 3 : 2);
        expect(solids.every((solid) => isValid(solid))).toBe(true);
      } finally {
        solids.forEach((solid) => solid.delete());
        part.delete();
      }
    }
    const [binPlate] = await buildBookBinPlateFiles(
      filled,
      layout,
      async (bin) => (await exportBin(matchingBookBin(filled, bin), 'stl')).data
    );
    const files = unzipSync(binPlate.data);
    const manifest = strFromU8(files['Metadata/model_settings.config']);
    expect(manifest).toContain('Small bin');
    expect(manifest).toContain('Second bin');
    expect(manifest.match(/key="extruder" value="4"/g)).toHaveLength(4);
    expect(Object.keys(files).some((name) => name.includes('project_settings'))).toBe(false);
  }, 240_000);

  it('exports an STL for each printed piece, and all three in one STEP', async () => {
    const structure = bookItemStructure(plan.structure);
    const stl = await exportBook(structure, 'stl');
    expect(stl.fileName).toBe('book_box_2x3_4u_stl.zip');
    const files = unzipSync(new Uint8Array(stl.data));
    expect(Object.keys(files).sort()).toEqual([
      'book_box_2x3_4u_base.stl',
      'book_box_2x3_4u_lid.stl',
      'book_box_2x3_4u_spine.stl',
    ]);
    for (const data of Object.values(files)) {
      const triangles = new DataView(data.buffer, data.byteOffset).getUint32(80, true);
      expect(triangles).toBeGreaterThan(1000);
      expect(data.byteLength).toBe(84 + triangles * 50);
    }

    const step = await exportBook(structure, 'step');
    expect(step.fileName).toBe('book_box_2x3_4u.step');
    const text = new TextDecoder().decode(step.data.slice(0, 64));
    expect(text).toContain('ISO-10303-21');
    expect(step.data.byteLength).toBeGreaterThan(10000);
  }, 240000);
});

describe.each([
  ['the smallest', { columns: 1, rows: 1, heightUnits: 3, magnetId: '4x3' }],
  ['a large one with 6 mm magnets', { columns: 4, rows: 5, heightUnits: 6, magnetId: '6x3' }],
])('book box, %s', (_label, structure) => {
  it('builds closed bodies that close, and open flat, without touching', () => {
    const plan = resolveBookPlan(structure);
    const box = buildBookBox(plan);
    const pageBlock = body(box.pieces.base, BOOK_BODY.pageBlock);
    const backCover = body(box.pieces.base, BOOK_BODY.backCover);
    try {
      for (const { name, solid } of box.bodies) {
        expect(exportMeshStats(solid), name).toMatchObject({
          boundaryEdges: 0,
          nonManifoldEdges: 0,
          misorientedEdges: 0,
        });
      }
      for (const openDeg of [0, 90, 180]) {
        const spine = spineInBook(plan, body(box.pieces.spine, BOOK_BODY.spine), openDeg);
        const lid = lidInBook(plan, body(box.pieces.lid, BOOK_BODY.frontCover), openDeg);
        const panel = lidInBook(plan, body(box.pieces.lid, BOOK_BODY.lidPanel), openDeg);
        try {
          for (const part of [spine, lid, panel]) {
            expect(sharedVolumeMm3(part, pageBlock), `${openDeg}`).toBeLessThan(TOUCH_MM3);
            expect(sharedVolumeMm3(part, backCover), `${openDeg}`).toBeLessThan(TOUCH_MM3);
          }
          expect(sharedVolumeMm3(lid, spine), `${openDeg}`).toBeLessThan(TOUCH_MM3);
          if (openDeg === 0) expect(getBounds(lid).zMax).toBeCloseTo(plan.closedSizeMm.z, 1);
        } finally {
          for (const part of [spine, lid, panel]) part.delete();
        }
      }
    } finally {
      disposeBookBox(box);
    }
  }, 240000);
});
