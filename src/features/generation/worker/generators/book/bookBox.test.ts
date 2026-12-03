// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cylinder, getBounds, mesh, translate } from 'brepjs';
import type { Shape3D } from 'brepjs';
import type { MeshData } from '@/features/generation/bridge/types';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import {
  BOOK_DOVETAIL_DEPTH_MM,
  BOOK_HINGE_AXIS_Z_MM,
  BOOK_HINGE_KNUCKLE_RADIUS_MM,
} from '@/shared/constants/bookFit';
import { BOOK_LID_PANEL_DEPTH_MM, BOOK_SNAP_BARB_HEIGHT_MM } from '@/shared/constants/bookShell';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import { resolveBookPlan } from '@/shared/utils/bookPlan';
import type { BookPlan } from '@/shared/utils/bookPlan';
import { seatDepth } from '../__kernel-tests__/binSeating';
import { boundingBox } from '../__kernel-tests__/meshAssertions';
import { exportMeshStats, sharedVolumeMm3, volumeMm3 } from '../__kernel-tests__/solidProbes';
import { getGenerateBin, initBrepjs } from '../__kernel-tests__/wasmInit';
import { EXPORT_ANGULAR_TOLERANCE_RAD, EXPORT_TOLERANCE } from '../utils/tolerances';
import { bookSnapPocketHeightMm } from './bookBase';
import { BOOK_BODY, buildBookBox, disposeBookBox, lidInBook, spineInBook } from './bookBox';
import type { BookBox } from './bookBox';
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

beforeAll(async () => {
  await initBrepjs();
}, 60000);

describe('book box, 2x3 cells and 4U', () => {
  let plan: BookPlan;
  let box: BookBox;
  let backCover: Shape3D;
  let pageBlock: Shape3D;
  let frontCover: Shape3D;
  let lidPanel: Shape3D;
  let spine: Shape3D;
  /** The spine where it stands in the book. */
  let spineStood: Shape3D;

  beforeAll(() => {
    plan = resolveBookPlan();
    box = buildBookBox(plan);
    backCover = body(box.base, BOOK_BODY.backCover);
    pageBlock = body(box.base, BOOK_BODY.pageBlock);
    frontCover = body(box.lidAndSpine, BOOK_BODY.frontCover);
    lidPanel = body(box.lidAndSpine, BOOK_BODY.lidPanel);
    spine = body(box.lidAndSpine, BOOK_BODY.spine);
    spineStood = spineInBook(plan, spine);
  }, 120000);
  afterAll(() => {
    spineStood.delete();
    disposeBookBox(box);
  });

  it('builds every body closed and wound outward', () => {
    for (const piece of [box.base, box.lidAndSpine]) {
      for (const { name, solid } of piece.bodies) {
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
    expect(cover.zMax).toBeCloseTo(plan.coverThicknessMm, 1);

    const block = getBounds(pageBlock);
    // The rails stand out of the spine wall.
    expect(block.xMin).toBeCloseTo(plan.pageBlock.xMin - BOOK_DOVETAIL_DEPTH_MM, 1);
    expect(block.xMax).toBeCloseTo(plan.pageBlock.xMax, 1);
    expect(block.yMin).toBeCloseTo(plan.pageBlock.yMin, 1);
    expect(block.yMax).toBeCloseTo(plan.pageBlock.yMax, 1);
    expect(block.zMin).toBeCloseTo(plan.coverThicknessMm, 1);
    expect(block.zMax).toBeCloseTo(plan.z.wallTop, 1);
    expect(sharedVolumeMm3(backCover, pageBlock)).toBeLessThan(TOUCH_MM3);
  });

  it('prints the lid and spine flat, either side of the hinge axis', () => {
    const barrelTop = BOOK_HINGE_AXIS_Z_MM + BOOK_HINGE_KNUCKLE_RADIUS_MM;
    const lid = getBounds(frontCover);
    expect(lid.xMin).toBeCloseTo(-BOOK_HINGE_AXIS_Z_MM, 1);
    expect(lid.xMax).toBeCloseTo(plan.lidLeafMm, 1);
    expect(lid.yMin).toBeCloseTo(-plan.cover.yMax, 1);
    expect(lid.yMax).toBeCloseTo(-plan.cover.yMin, 1);
    expect(lid.zMin).toBeCloseTo(0, 1);
    expect(lid.zMax).toBeCloseTo(barrelTop, 1);

    const panel = getBounds(lidPanel);
    expect(panel.zMin).toBeCloseTo(plan.coverThicknessMm, 1);
    expect(panel.zMax).toBeCloseTo(plan.coverThicknessMm + BOOK_LID_PANEL_DEPTH_MM, 1);
    expect(sharedVolumeMm3(frontCover, lidPanel)).toBeLessThan(TOUCH_MM3);

    const leaf = getBounds(spine);
    expect(leaf.xMin).toBeCloseTo(-plan.spineLeafMm, 1);
    expect(leaf.xMax).toBeCloseTo(BOOK_HINGE_AXIS_Z_MM, 1);
    expect(leaf.zMin).toBeCloseTo(0, 1);
    expect(leaf.zMax).toBeCloseTo(barrelTop, 1);
  });

  it('closes into the planned outside size', () => {
    const lid = lidInBook(plan, frontCover);
    try {
      const lidBounds = getBounds(lid);
      const spineBounds = getBounds(spineStood);
      expect(lidBounds.zMax).toBeCloseTo(plan.z.top, 1);
      expect(lidBounds.zMin).toBeCloseTo(plan.z.top - BOOK_HINGE_AXIS_Z_MM - 3, 1);
      expect(lidBounds.xMax).toBeCloseTo(plan.cover.xMax, 1);
      expect(lidBounds.xMin).toBeCloseTo(plan.cover.xMin, 1);
      expect(spineBounds.xMin).toBeCloseTo(plan.spine.outerX, 1);
      expect(spineBounds.xMax).toBeCloseTo(plan.spine.innerX + 1.4, 1);
      expect(spineBounds.zMin).toBeCloseTo(plan.spine.bottomZ, 1);
      expect(spineBounds.zMax).toBeCloseTo(plan.z.top, 1);
      expect(spineBounds.yMin).toBeCloseTo(plan.cover.yMin, 1);
      expect(spineBounds.yMax).toBeCloseTo(plan.cover.yMax, 1);
    } finally {
      lid.delete();
    }
  });

  it('seats the spine clear of the base, held by its rails and its catch', () => {
    expect(sharedVolumeMm3(spineStood, pageBlock)).toBeLessThan(TOUCH_MM3);
    expect(sharedVolumeMm3(spineStood, backCover)).toBeLessThan(TOUCH_MM3);
    // Pulled off the wall, the grooves hang on the rails.
    expect(sharedWith(pageBlock, translate(spineStood, [-0.6, 0, 0]))).toBeGreaterThan(1);
    // Lifted, the barbs meet the pockets' roofs.
    expect(sharedWith(pageBlock, translate(spineStood, [0, 0, 1]))).toBeGreaterThan(
      0.5 * BOOK_SNAP_BARB_HEIGHT_MM
    );
  });
  it('closes the lid onto the walls with nothing in the way', () => {
    for (const part of [frontCover, lidPanel]) {
      const closed = lidInBook(plan, part);
      try {
        expect(sharedVolumeMm3(closed, pageBlock)).toBeLessThan(TOUCH_MM3);
        expect(sharedVolumeMm3(closed, backCover)).toBeLessThan(TOUCH_MM3);
        expect(sharedVolumeMm3(closed, spineStood)).toBeLessThan(TOUCH_MM3);
      } finally {
        closed.delete();
      }
    }
    // A panel a millimetre out of place would be in the fore-edge wall.
    expect(sharedWith(pageBlock, translate(lidInBook(plan, lidPanel), [1, 0, 0]))).toBeGreaterThan(
      1
    );
    const panel = lidInBook(plan, lidPanel);
    try {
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

  it('prints the lid in line with the spine, a quarter turn from closed', () => {
    const viaSpine = spineInBook(plan, frontCover);
    const viaLid = lidInBook(plan, frontCover, 90);
    try {
      const a = getBounds(viaSpine);
      const b = getBounds(viaLid);
      for (const key of ['xMin', 'xMax', 'yMin', 'yMax', 'zMin', 'zMax'] as const) {
        expect(b[key], key).toBeCloseTo(a[key], 3);
      }
      expect(volumeMm3(viaLid) - sharedVolumeMm3(viaSpine, viaLid)).toBeLessThan(TOUCH_MM3);
    } finally {
      viaSpine.delete();
      viaLid.delete();
    }
  });

  it('swings the lid from closed to flat open without touching anything', () => {
    // Close steps near shut, where the panel's far edge passes the fore-edge wall.
    const angles = [0.5, 1, 1.5, 2, 2.5];
    for (let deg = 3; deg <= 198; deg += 5) angles.push(deg);
    for (const deg of angles) {
      for (const part of [frontCover, lidPanel]) {
        const turned = lidInBook(plan, part, deg);
        try {
          expect(sharedVolumeMm3(turned, pageBlock), `page block at ${deg}`).toBeLessThan(
            TOUCH_MM3
          );
          expect(sharedVolumeMm3(turned, spineStood), `spine at ${deg}`).toBeLessThan(TOUCH_MM3);
          expect(sharedVolumeMm3(turned, backCover), `back cover at ${deg}`).toBeLessThan(
            TOUCH_MM3
          );
        } finally {
          turned.delete();
        }
      }
    }
  }, 240000);

  it('stops the open lid against the spine a little past flat', () => {
    expect(sharedWith(spineStood, lidInBook(plan, frontCover, 206))).toBeGreaterThan(0.01);
  });

  it('slides the spine down its rails, touching only where a barb passes its arm', () => {
    // Two barbs, each about 3.7 mm³.
    const barbs = 8;
    // Once the whole barb has risen past the wall top.
    const clearOfArms = plan.z.wallTop - plan.snaps.catchZ + bookSnapPocketHeightMm();
    const travel = plan.z.wallTop - plan.spine.bottomZ + 2;
    for (let lift = 0.75; lift < travel; lift += 1.5) {
      const lifted = translate(spineStood, [0, 0, lift]);
      try {
        const shared = sharedVolumeMm3(lifted, pageBlock);
        if (lift > clearOfArms) expect(shared, `lifted ${lift}`).toBeLessThan(TOUCH_MM3);
        else expect(shared, `lifted ${lift}`).toBeLessThan(barbs);
        expect(sharedVolumeMm3(lifted, backCover), `lifted ${lift}`).toBeLessThan(TOUCH_MM3);
      } finally {
        lifted.delete();
      }
    }
  }, 120000);

  it('bores each magnet pair on one line, with a magnet clear in both pockets', () => {
    const { size, pocketDepthMm, centers } = plan.magnets;
    const lid = lidInBook(plan, frontCover);
    try {
      for (const center of centers) {
        const pair = cylinder(size.diameterMm / 2, 2 * pocketDepthMm - 0.2, {
          at: [center.x, center.y, plan.z.wallTop - pocketDepthMm + 0.1],
          axis: [0, 0, 1],
        });
        try {
          expect(sharedVolumeMm3(pair, pageBlock)).toBeLessThan(TOUCH_MM3);
          expect(sharedVolumeMm3(pair, lid)).toBeLessThan(TOUCH_MM3);
        } finally {
          pair.delete();
        }
      }
    } finally {
      lid.delete();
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

describe.each([
  ['the smallest', { columns: 1, rows: 1, heightUnits: 3, magnetId: '4x3' }],
  ['a large one with 6 mm magnets', { columns: 4, rows: 5, heightUnits: 6, magnetId: '6x3' }],
])('book box, %s', (_label, structure) => {
  it('builds closed bodies that close without touching', () => {
    const plan = resolveBookPlan(structure);
    const box = buildBookBox(plan);
    const spineStood = spineInBook(plan, body(box.lidAndSpine, BOOK_BODY.spine));
    const lid = lidInBook(plan, body(box.lidAndSpine, BOOK_BODY.frontCover));
    const panel = lidInBook(plan, body(box.lidAndSpine, BOOK_BODY.lidPanel));
    try {
      for (const piece of [box.base, box.lidAndSpine]) {
        for (const { name, solid } of piece.bodies) {
          expect(exportMeshStats(solid), name).toMatchObject({
            boundaryEdges: 0,
            nonManifoldEdges: 0,
            misorientedEdges: 0,
          });
        }
      }
      const pageBlock = body(box.base, BOOK_BODY.pageBlock);
      for (const part of [spineStood, lid, panel]) {
        expect(sharedVolumeMm3(part, pageBlock)).toBeLessThan(TOUCH_MM3);
      }
      expect(sharedVolumeMm3(lid, spineStood)).toBeLessThan(TOUCH_MM3);
      expect(getBounds(lid).zMax).toBeCloseTo(plan.closedSizeMm.z, 6);
    } finally {
      for (const part of [spineStood, lid, panel]) part.delete();
      disposeBookBox(box);
    }
  }, 240000);
});
