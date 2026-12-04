/**
 * Book Fit Kit: small prints that find a printer's own numbers before a whole
 * book is printed with them.
 *
 * The mechanical kit is one color: a ladder of pinned hinges, each two leaves
 * and a length of filament, and a ladder of magnet bores. Whichever coupon
 * moves freely without rattling names the clearance to use.
 *
 * The color strip is four toolheads: inlaid text and lines on the bed face, at
 * the sizes a cover can carry, and bars that show toolhead misalignment.
 */

import { clone, cut, cutAll, cylinder, translate, unwrap, withScope } from 'brepjs';
import type { DisposalScope, Shape3D, ValidSolid } from 'brepjs';
import {
  BOOK_COVER_THICKNESS_MM,
  BOOK_FIT_LATCH_LADDER_MM,
  BOOK_FIT_MAGNET_BORE_LADDER_MM,
  BOOK_FIT_PIN_BORE_LADDER_MM,
  BOOK_HINGE_LEAF_EDGE_MM,
  BOOK_HINGE_PIN_DIAMETER_MM,
  BOOK_MAGNET_POCKET_EXTRA_DEPTH_MM,
  BOOK_MAGNET_SIZES,
  DEFAULT_BOOK_FIT_PROFILE,
} from '@/shared/constants/bookFit';
import { BOOK_COVER_CORNER_RADIUS_MM } from '@/shared/constants/bookShell';
import type { ThreeMFPiece } from '../../../export/threemfMultiPart';
import { JBM_ADVANCE_PER_GLYPH, minPrintableLabelFontMm } from '../couponHelpers';
import { COPLANAR_MARGIN } from '../generatorConstants';
import { bookPieceExtent, disposeBookPieces, meshBookPieces } from './bookMesh';
import { buildColorStrip } from './colorStrip';
import { buildTextPrism } from './labels';
import type { BookFitKitKind, BookFitKitOptions, BookFitPiece } from './fitKitTypes';
import type { BookText } from './labels';
import { buildHingedPlate, pinHingeLengthMm } from './pinHinge';
import type { KnuckleOwner, PinHingeSpec } from './pinHinge';
import { resolveBookPlan } from '@/shared/utils/bookPlan';
import { addLatchProfile, buildLatchProfile } from './bookLatch';
import { boxBetween } from './solids';

const M = COPLANAR_MARGIN;
const T = BOOK_COVER_THICKNESS_MM;
const LABEL_FONT: BookText['font'] = 'jetbrains-mono';
const LABEL_DEPTH = 0.6;
const LABEL_PAD = 1.5;
/** Bottom-to-top, the way a spine title reads. */
const UPRIGHT = -90;

/** Long enough for the pin's seat, and for the pin to drag as it does in a book. */
const HINGE_KNUCKLES: readonly number[] = [12, 12, 12];
const HINGE_LEAF_WIDTH = 16;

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

/** The two leaves of one hinge, which a length of filament joins as it joins a book. */
function buildHingeCoupon(boreExtraMm: number, fontMm: number): BookFitPiece[] {
  return withScope((scope) => {
    const hinge: PinHingeSpec = {
      yStart: 0,
      knuckleLengths: HINGE_KNUCKLES,
      gapMm: DEFAULT_BOOK_FIT_PROFILE.knuckleGapMm,
      boreDiameterMm: BOOK_HINGE_PIN_DIAMETER_MM + boreExtraMm,
    };
    const yHi = pinHingeLengthMm(hinge);
    const tag = boreExtraMm.toFixed(2);
    const leaf = (owner: KnuckleOwner): BookFitPiece => {
      const blank = buildHingedPlate(scope, {
        thicknessMm: T,
        yLo: 0,
        yHi,
        left: { axisX: 0, owner, hinge, pinEntry: 1 },
        right: { x: HINGE_LEAF_WIDTH, cornerRadiusMm: BOOK_COVER_CORNER_RADIUS_MM },
        roundInnerLeafEdge: true,
      });
      const label = engraved(
        scope,
        tag,
        fontMm,
        (BOOK_HINGE_LEAF_EDGE_MM + HINGE_LEAF_WIDTH) / 2,
        yHi / 2,
        T,
        UPRIGHT
      );
      const solid = scope.register(unwrap(cut(blank as ValidSolid, label as ValidSolid)));
      const name = `Hinge ${tag} ${owner} leaf`;
      return { name, bodies: [{ name, toolhead: 1, solid: owned(solid) }] };
    };
    return [leaf('cover'), leaf('spine')];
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

function buildLatchCoupon(clearance: number, fontMm: number): BookFitPiece[] {
  const plan = resolveBookPlan({
    columns: 1,
    rows: 1,
    heightUnits: 3,
    snapLatch: true,
    fit: { ...DEFAULT_BOOK_FIT_PROFILE, latchClearanceMm: clearance },
  });
  const { latch } = plan;
  if (!latch) throw new Error('Missing latch coupon plan');
  return withScope((scope) => {
    const wallX = plan.pageBlock.xMax;
    const lidX = plan.coverLeafMm;
    const half = latch.catchCut.halfWidth + 1.5;
    const width = fontMm + 5;
    const spring = scope.register(
      boxBetween([wallX - width, -half, 0], [wallX, half, plan.z.wallTop])
    );
    const catchBlank = scope.register(boxBetween([lidX - width, -half, 0], [lidX, half, T]));
    const tag = clearance.toFixed(2);
    const catchCut = buildLatchProfile(scope, latch.catchCut);
    const coupon = (part: string, solid: Shape3D, x: number, z: number): BookFitPiece => {
      const name = `Latch ${tag} ${part}`;
      const label = engraved(scope, tag, fontMm, x - width + 1 + fontMm / 2, 0, z, UPRIGHT);
      const marked = scope.register(unwrap(cut(solid as ValidSolid, label as ValidSolid)));
      return { name, bodies: [{ name, toolhead: 1, solid: owned(marked) }] };
    };
    return [
      coupon('spring', addLatchProfile(scope, spring, latch.spring), wallX, plan.z.wallTop),
      coupon(
        'catch',
        scope.register(unwrap(cut(catchBlank as ValidSolid, catchCut as ValidSolid))),
        lidX,
        T
      ),
    ];
  });
}

/** Lay the pieces out left to right in rows, replacing each solid with its moved copy. */
function arrangeInRows(pieces: readonly BookFitPiece[]): BookFitPiece[] {
  let x = 0;
  let y = 0;
  let rowDepth = 0;
  return pieces.map((piece) => {
    const extent = bookPieceExtent(piece);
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
    ...BOOK_FIT_PIN_BORE_LADDER_MM.flatMap((extraMm) => buildHingeCoupon(extraMm, fontMm)),
    buildMagnetBlock(fontMm),
    ...BOOK_FIT_LATCH_LADDER_MM.flatMap((clearance) => buildLatchCoupon(clearance, fontMm)),
  ]);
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
      pieces: meshBookPieces(pieces),
      firstLayerOrder: sharedFirstLayerOrder(pieces),
    };
  } finally {
    disposeBookPieces(pieces);
  }
}
