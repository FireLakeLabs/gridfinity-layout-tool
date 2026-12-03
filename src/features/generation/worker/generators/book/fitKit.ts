/**
 * Book Fit Kit: small prints that find a printer's own numbers before a whole
 * book is printed with them.
 *
 * The mechanical kit is one color: a ladder of hinges, a ladder of dovetail
 * grooves with one key, and a ladder of magnet bores. Whichever coupon moves
 * freely without rattling names the clearance to use.
 *
 * The color strip is four toolheads: inlaid text and lines on the bed face, at
 * the sizes a cover can carry, and bars that show toolhead misalignment.
 */

import {
  clone,
  cut,
  cutAll,
  cylinder,
  getBounds,
  mesh,
  translate,
  unwrap,
  withScope,
} from 'brepjs';
import type { DisposalScope, Shape3D, ValidSolid } from 'brepjs';
import {
  BOOK_COVER_THICKNESS_MM,
  BOOK_DOVETAIL_DEPTH_MM,
  BOOK_FIT_DOVETAIL_LADDER_MM,
  BOOK_FIT_HINGE_LADDER_MM,
  BOOK_FIT_MAGNET_BORE_LADDER_MM,
  BOOK_HINGE_LEAF_EDGE_MM,
  BOOK_MAGNET_POCKET_EXTRA_DEPTH_MM,
  BOOK_MAGNET_SIZES,
} from '@/shared/constants/bookFit';
import type { ThreeMFPart, ThreeMFPiece } from '../../../export/threemfMultiPart';
import { JBM_ADVANCE_PER_GLYPH, minPrintableLabelFontMm } from '../couponHelpers';
import { COPLANAR_MARGIN } from '../generatorConstants';
import { sketch } from '../meshUtils';
import { EXPORT_ANGULAR_TOLERANCE_RAD, EXPORT_TOLERANCE } from '../utils/tolerances';
import { buildColorStrip } from './colorStrip';
import { buildHingedLeaf, coneHingeLengthMm } from './coneHinge';
import type { ConeHingeSpec, HingeLeafSpec, HingeSide } from './coneHinge';
import {
  buildDovetailGrooveCutter,
  dovetailRailSection,
  dovetailTipWidthMm,
} from './dovetailJoint';
import { buildTextPrism } from './labels';
import type { BookFitBody, BookFitKitKind, BookFitKitOptions, BookFitPiece } from './fitKitTypes';
import type { BookText } from './labels';
import { boxBetween, polygon } from './solids';
import type { Point2 } from './solids';

const M = COPLANAR_MARGIN;
const T = BOOK_COVER_THICKNESS_MM;
const LABEL_FONT: BookText['font'] = 'jetbrains-mono';
const LABEL_DEPTH = 0.6;
const LABEL_PAD = 1.5;
/** Bottom-to-top, the way a spine title reads. */
const UPRIGHT = -90;

const HINGE_KNUCKLES: readonly number[] = [6, 8, 6];
const HINGE_END_INSET = 2;
const HINGE_LEAF_WIDTH = 16;

const DOVETAIL_PLATE_LENGTH = 30;
const DOVETAIL_PITCH = 15;
/**
 * A groove's label sits close on its right, with a wider land before the next
 * groove, so nobody reads a label against the groove on its other side.
 */
const DOVETAIL_LABEL_OFFSET = 6;
const DOVETAIL_FIRST_X = 5;
const DOVETAIL_KEY_WIDTH = 14;
const DOVETAIL_KEY_DEPTH = 6;
const DOVETAIL_KEY_LENGTH = 24;
/**
 * The key's rail starts this deep at the bed and grows to full depth at 45°. A
 * full-depth rail from the first layer would carry that layer's squash round
 * its whole undercut, and the key would not enter a groove that fits it.
 */
const DOVETAIL_KEY_RAIL_FOOT = 0.4;

const MAGNET_FLOOR = 1.2;
const MAGNET_ROW_PITCH = 10;

const PLATE_ROW_WIDTH = 110;
const PLATE_GAP = 4;

function labelFontMm(options: BookFitKitOptions): number {
  return minPrintableLabelFontMm(options.nozzleSizeMm);
}

function labelLengthMm(glyphs: number, fontMm: number): number {
  return glyphs * JBM_ADVANCE_PER_GLYPH * fontMm;
}

function engraved(
  scope: DisposalScope,
  text: string,
  fontMm: number,
  centerX: number,
  centerY: number,
  topZ: number,
  angleDeg?: number
): Shape3D {
  return buildTextPrism(scope, {
    text,
    font: LABEL_FONT,
    fontSizeMm: fontMm,
    centerX,
    centerY,
    zLo: topZ - LABEL_DEPTH,
    zHi: topZ,
    ...(angleDeg !== undefined ? { angleDeg } : {}),
  });
}

function owned(solid: Shape3D): Shape3D {
  return unwrap(clone(solid));
}

function buildHingeCoupon(clearanceMm: number, fontMm: number): BookFitPiece {
  return withScope((scope) => {
    const hinge: ConeHingeSpec = {
      yStart: HINGE_END_INSET,
      knuckleLengths: HINGE_KNUCKLES,
      clearanceMm,
    };
    const yHi = 2 * HINGE_END_INSET + coneHingeLengthMm(hinge);
    const leaf = (side: HingeSide): HingeLeafSpec => ({
      side,
      thicknessMm: T,
      widthFromAxisMm: HINGE_LEAF_WIDTH,
      yLo: 0,
      yHi,
    });
    const spine = buildHingedLeaf(scope, [hinge], leaf('spine'));
    const blank = buildHingedLeaf(scope, [hinge], leaf('lid'));
    const label = engraved(
      scope,
      clearanceMm.toFixed(2),
      fontMm,
      (BOOK_HINGE_LEAF_EDGE_MM + HINGE_LEAF_WIDTH) / 2,
      yHi / 2,
      T,
      UPRIGHT
    );
    const lid = scope.register(unwrap(cut(blank as ValidSolid, label as ValidSolid)));
    const tag = clearanceMm.toFixed(2);
    return {
      name: `Hinge ${tag}`,
      bodies: [
        { name: `Hinge ${tag} lid leaf`, toolhead: 1, solid: owned(lid) },
        { name: `Hinge ${tag} spine leaf`, toolhead: 1, solid: owned(spine) },
      ],
    };
  });
}

function buildDovetailPlate(fontMm: number): BookFitPiece {
  return withScope((scope) => {
    const count = BOOK_FIT_DOVETAIL_LADDER_MM.length;
    const width =
      DOVETAIL_FIRST_X +
      (count - 1) * DOVETAIL_PITCH +
      DOVETAIL_LABEL_OFFSET +
      fontMm / 2 +
      LABEL_PAD;
    const slab = scope.register(boxBetween([0, 0, 0], [width, DOVETAIL_PLATE_LENGTH, T]));
    const cutters: Shape3D[] = [];
    BOOK_FIT_DOVETAIL_LADDER_MM.forEach((clearanceMm, i) => {
      const centerX = DOVETAIL_FIRST_X + i * DOVETAIL_PITCH;
      cutters.push(
        buildDovetailGrooveCutter(scope, {
          centerX,
          topZ: T,
          yLo: 0,
          yHi: DOVETAIL_PLATE_LENGTH,
          clearanceMm,
        })
      );
      cutters.push(
        engraved(
          scope,
          clearanceMm.toFixed(2),
          fontMm,
          centerX + DOVETAIL_LABEL_OFFSET,
          DOVETAIL_PLATE_LENGTH / 2,
          T,
          UPRIGHT
        )
      );
    });
    const plate = scope.register(unwrap(cutAll(slab as ValidSolid, cutters as ValidSolid[])));
    return {
      name: 'Dovetail grooves',
      bodies: [{ name: 'Dovetail grooves', toolhead: 1, solid: owned(plate) }],
    };
  });
}

/**
 * The rail that tries every groove. It prints standing on end, the way the
 * book's body prints, so its section is exact; the plan profile below is that
 * section with a block behind it to hold.
 */
function buildDovetailKey(): BookFitPiece {
  return withScope((scope) => {
    const half = DOVETAIL_KEY_WIDTH / 2;
    const outline: Point2[] = [
      [-half, DOVETAIL_KEY_DEPTH],
      [-half, 0],
      ...dovetailRailSection().map(([across, out]): Point2 => [across, -out]),
      [half, 0],
      [half, DOVETAIL_KEY_DEPTH],
    ];
    const blank = scope.register(sketch(polygon(outline), 'XY', 0).extrude(DOVETAIL_KEY_LENGTH));
    const foot = DOVETAIL_KEY_RAIL_FOOT;
    const reach = BOOK_DOVETAIL_DEPTH_MM + M;
    const ramp = polygon([
      [M - foot, -M],
      [-reach, -M],
      [-reach, reach - foot],
    ]);
    const span = dovetailTipWidthMm() / 2 + M;
    const cutter = scope.register(sketch(ramp, 'YZ', -span).extrude(2 * span));
    const key = scope.register(unwrap(cut(blank as ValidSolid, cutter as ValidSolid)));
    return {
      name: 'Dovetail key',
      bodies: [{ name: 'Dovetail key', toolhead: 1, solid: owned(key) }],
    };
  });
}

function formatBoreDelta(deltaMm: number): string {
  return `${deltaMm > 0 ? '+' : ''}${deltaMm.toFixed(1)}`;
}

function buildMagnetBlock(fontMm: number): BookFitPiece {
  return withScope((scope) => {
    const labelColumn = labelLengthMm(3, fontMm) + 2 * LABEL_PAD;
    const columnPitch = labelLengthMm(4, fontMm) + 2 * LABEL_PAD;
    const header = fontMm + LABEL_PAD;
    const columns = BOOK_FIT_MAGNET_BORE_LADDER_MM.length;
    const rows = BOOK_MAGNET_SIZES.length;
    const width = labelColumn + columns * columnPitch;
    const depth = header + rows * MAGNET_ROW_PITCH;
    const thickness =
      Math.max(...BOOK_MAGNET_SIZES.map((m) => m.heightMm)) +
      BOOK_MAGNET_POCKET_EXTRA_DEPTH_MM +
      MAGNET_FLOOR;
    const columnX = (j: number): number => labelColumn + (j + 0.5) * columnPitch;
    const rowY = (i: number): number => depth - header - (i + 0.5) * MAGNET_ROW_PITCH;

    const slab = scope.register(boxBetween([0, 0, 0], [width, depth, thickness]));
    const cutters: Shape3D[] = [];
    BOOK_FIT_MAGNET_BORE_LADDER_MM.forEach((deltaMm, j) => {
      cutters.push(
        engraved(scope, formatBoreDelta(deltaMm), fontMm, columnX(j), depth - header / 2, thickness)
      );
    });
    BOOK_MAGNET_SIZES.forEach((magnet, i) => {
      cutters.push(engraved(scope, magnet.id, fontMm, labelColumn / 2, rowY(i), thickness));
      const pocket = magnet.heightMm + BOOK_MAGNET_POCKET_EXTRA_DEPTH_MM;
      BOOK_FIT_MAGNET_BORE_LADDER_MM.forEach((deltaMm, j) => {
        cutters.push(
          scope.register(
            cylinder((magnet.diameterMm + deltaMm) / 2, pocket + M, {
              at: [columnX(j), rowY(i), thickness - pocket],
              axis: [0, 0, 1],
            })
          )
        );
      });
    });
    const block = scope.register(unwrap(cutAll(slab as ValidSolid, cutters as ValidSolid[])));
    return {
      name: 'Magnet bores',
      bodies: [{ name: 'Magnet bores', toolhead: 1, solid: owned(block) }],
    };
  });
}

interface Extent {
  readonly xMin: number;
  readonly xMax: number;
  readonly yMin: number;
  readonly yMax: number;
}

function pieceExtent(piece: BookFitPiece): Extent {
  const all = piece.bodies.map((body) => getBounds(body.solid));
  return {
    xMin: Math.min(...all.map((b) => b.xMin)),
    xMax: Math.max(...all.map((b) => b.xMax)),
    yMin: Math.min(...all.map((b) => b.yMin)),
    yMax: Math.max(...all.map((b) => b.yMax)),
  };
}

/** Lay the pieces out left to right in rows, replacing each solid with its moved copy. */
function arrangeInRows(pieces: readonly BookFitPiece[]): BookFitPiece[] {
  let x = 0;
  let y = 0;
  let rowDepth = 0;
  return pieces.map((piece) => {
    const extent = pieceExtent(piece);
    const width = extent.xMax - extent.xMin;
    const depth = extent.yMax - extent.yMin;
    if (x > 0 && x + width > PLATE_ROW_WIDTH) {
      x = 0;
      y += rowDepth + PLATE_GAP;
      rowDepth = 0;
    }
    const shift: [number, number, number] = [x - extent.xMin, y - extent.yMin, 0];
    x += width + PLATE_GAP;
    rowDepth = Math.max(rowDepth, depth);
    return {
      name: piece.name,
      bodies: piece.bodies.map((body) => {
        const moved = translate(body.solid, shift);
        body.solid.delete();
        return { ...body, solid: moved };
      }),
    };
  });
}

/**
 * Text fonts must be loaded first: `jetbrains-mono` for the mechanical kit,
 * `atkinson` and `atkinson-bold` for the color strip.
 */
export function buildBookFitKit(
  kind: BookFitKitKind,
  options: BookFitKitOptions = {}
): BookFitPiece[] {
  if (kind === 'color') return [buildColorStrip(options)];
  const fontMm = labelFontMm(options);
  return arrangeInRows([
    ...BOOK_FIT_HINGE_LADDER_MM.map((clearanceMm) => buildHingeCoupon(clearanceMm, fontMm)),
    buildDovetailKey(),
    buildDovetailPlate(fontMm),
    buildMagnetBlock(fontMm),
  ]);
}

export function disposeBookFitKit(pieces: readonly BookFitPiece[]): void {
  for (const piece of pieces) for (const body of piece.bodies) body.solid.delete();
}

/** Whether the 3MF writer, which welds vertices at six decimals, would make these one vertex. */
function welds(p: readonly number[], q: readonly number[]): boolean {
  return p.every((value, axis) => value.toFixed(6) === q[axis].toFixed(6));
}

/** Triangle soup at the export tolerances, without the slivers welding would collapse. */
function meshBody(body: BookFitBody): ThreeMFPart {
  const tessellated = mesh(body.solid, {
    tolerance: EXPORT_TOLERANCE,
    angularTolerance: EXPORT_ANGULAR_TOLERANCE_RAD,
  });
  const points = tessellated.vertices;
  const { triangles } = tessellated;
  const vertices: number[] = [];
  const normals: number[] = [];
  for (let t = 0; t < triangles.length; t += 3) {
    const corners = [triangles[t], triangles[t + 1], triangles[t + 2]].map((i) => [
      Math.fround(points[i * 3]),
      Math.fround(points[i * 3 + 1]),
      Math.fround(points[i * 3 + 2]),
    ]);
    const [a, b, c] = corners;
    // Only a triangle with two corners on one welded vertex goes. One with
    // three distinct corners in a line fills a T-junction, and dropping it
    // would open the surface.
    if (welds(a, b) || welds(b, c) || welds(a, c)) continue;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const length = Math.hypot(n[0], n[1], n[2]) || 1;
    for (const corner of corners) {
      vertices.push(corner[0], corner[1], corner[2]);
      normals.push(n[0] / length, n[1] / length, n[2] / length);
    }
  }
  return {
    name: body.name,
    extruder: body.toolhead,
    vertices: new Float32Array(vertices),
    normals: new Float32Array(normals),
  };
}

export interface BookFitKitExport {
  readonly fileName: string;
  /** One plate's worth, ready for `build3MFMultiPartBuffer`. */
  readonly pieces: readonly ThreeMFPiece[];
  /** Pass it to the writer with the pieces. A kit with no inlay has none. */
  readonly firstLayerOrder?: readonly number[];
}

/** One plate has one order, so two inlaid pieces on it have to agree. */
function sharedFirstLayerOrder(pieces: readonly BookFitPiece[]): readonly number[] | undefined {
  const orders = pieces.flatMap((piece) => (piece.firstLayerOrder ? [piece.firstLayerOrder] : []));
  if (orders.some((order) => order.join() !== orders[0].join())) {
    throw new Error('book fit kit: pieces on one plate ask for different first layer orders');
  }
  return orders[0];
}

export function exportBookFitKit(
  kind: BookFitKitKind,
  options: BookFitKitOptions = {}
): BookFitKitExport {
  const pieces = buildBookFitKit(kind, options);
  try {
    return {
      fileName: kind === 'color' ? 'book_fit_kit_color' : 'book_fit_kit_mechanical',
      pieces: pieces.map((piece) => ({ name: piece.name, parts: piece.bodies.map(meshBody) })),
      firstLayerOrder: sharedFirstLayerOrder(pieces),
    };
  } finally {
    disposeBookFitKit(pieces);
  }
}
