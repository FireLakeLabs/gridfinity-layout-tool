/**
 * Every dimension of a book box, derived in one place. The worker builds
 * solids from this and nothing else, so a readout and the printed part cannot
 * disagree.
 *
 * Assembled frame: the book lies closed on its back cover. Z is up from the
 * back cover's outer face. The pocket grid is centred on the origin in XY. The
 * spine is on −X, the fore-edge on +X, the head on +Y. The base is built and
 * printed in this frame.
 *
 * The lid and the spine are each built and printed flat, outer face on the
 * bed, in a frame of their own with the lid's hinge axis along Y on x = 0. The
 * lid lies on +X and the spine on −X, reaching back to the base's hinge axis.
 * A point of the closed lid at assembled (x, y, z) prints at
 * (x − axisX, −y, top − z). A point of the spine prints at
 * (z − frontAxisZ, −y, x − cover.xMin).
 */

import {
  BOOK_COVER_THICKNESS_MM,
  BOOK_HINGE_AXIS_Z_MM,
  BOOK_HINGE_LEAF_EDGE_MM,
  BOOK_HINGE_PIN_DIAMETER_MM,
  BOOK_MAGNET_POCKET_EXTRA_DEPTH_MM,
  BOOK_MAGNET_SIZES,
  bookInlayDepthMm,
} from '@/shared/constants/bookFit';
import type { BookFitProfile, BookMagnetSize } from '@/shared/constants/bookFit';
import {
  BOOK_COVER_CORNER_RADIUS_MM,
  BOOK_COVER_OVERHANG_MM,
  BOOK_HINGE_TARGET_KNUCKLE_MM,
  BOOK_INTERIOR_MARGIN_MM,
  BOOK_LID_PANEL_DEPTH_MM,
  BOOK_MAGNET_END_INSET_MM,
  BOOK_MAGNET_INNER_SKIN_MM,
  BOOK_MAGNET_OUTER_SKIN_MM,
  BOOK_PAPER_WALL_MM,
} from '@/shared/constants/bookShell';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import { magnetPositionsForCell } from '@/shared/generation/magnetPositions';
import { HALF_BIN_SCALE } from '@/core/constants';
import {
  BOOK_COLUMNS_RANGE,
  BOOK_HEIGHT_UNITS_RANGE,
  BOOK_ROWS_RANGE,
  DEFAULT_BOOK_STRUCTURE,
} from '@/shared/types/book';
import type { BookPieceId, BookStructure, BookTextRole } from '@/shared/types/book';
import { resolveBookJacketPlan, BOOK_JACKET_MARGIN_MM } from './bookJacketPlan';
import type { BookJacketPlan } from './bookJacketPlan';
import { normalizeBookSettings } from './bookSettings';
import { planBookLatch } from './bookLatchPlan';
import type { BookLatchPlan } from './bookLatchPlan';
import { normalizeBookBins } from './bookBinSchema';

export interface BookRect {
  readonly xMin: number;
  readonly xMax: number;
  readonly yMin: number;
  readonly yMax: number;
}

export interface BookPoint {
  readonly x: number;
  readonly y: number;
}

export interface BookTextSlot {
  readonly widthMm: number;
  readonly heightMm: number;
  readonly center: BookPoint;
  /** Rotation in print XY after mirroring the glyphs to read from the bed face. */
  readonly angleDeg: 0 | 90;
}

export interface BookPlan {
  readonly structure: BookStructure;
  readonly latch: BookLatchPlan | null;
  readonly fit: BookFitProfile;
  readonly inlayDepthMm: number;
  readonly jacket: BookJacketPlan;
  readonly textSlots: Readonly<Record<BookTextRole, BookTextSlot>>;
  /** Closed, outside: spine to fore-edge, tail to head, back cover to front. */
  readonly closedSizeMm: { readonly x: number; readonly y: number; readonly z: number };

  readonly grid: BookRect;
  readonly cellMm: number;
  readonly step: number;
  readonly cells: readonly BookPoint[];
  readonly binMagnets: {
    readonly centers: readonly BookPoint[];
    readonly boreDiameterMm: number;
    readonly pocketDepthMm: number;
  };
  /** The cavity the bins stand in. */
  readonly interior: BookRect;
  /** The walls' outer faces. The fore-edge wall is the thick one: it holds the magnets. */
  readonly pageBlock: BookRect;
  /** Both covers' outline, from the spine's outer face to the fore-edge. */
  readonly cover: BookRect;
  readonly coverThicknessMm: number;
  readonly cornerRadiusMm: number;

  readonly z: {
    /** Where a bin's foot stands: the back cover's inner face. */
    readonly pocketFloor: number;
    readonly gridTop: number;
    readonly binTop: number;
    /** The underside of the lid's inner panel. */
    readonly panelBottom: number;
    readonly wallTop: number;
    readonly top: number;
  };

  /**
   * The two hinges, one joining the spine to each cover. They share a knuckle
   * layout, and each takes a pin pushed in at the head.
   */
  readonly hinge: {
    /** Both axes stand over this X when the book is closed. */
    readonly axisX: number;
    readonly backAxisZ: number;
    readonly frontAxisZ: number;
    /** The first knuckle's face, at the tail. The knuckles run toward the head. */
    readonly yStart: number;
    /** Even positions belong to a cover, so a cover holds both ends of each pin. */
    readonly knuckleLengths: readonly number[];
    readonly knuckleGapMm: number;
    readonly boreDiameterMm: number;
    readonly pinLengthMm: number;
  };
  /** Each cover's reach from its hinge axis to the fore-edge. */
  readonly coverLeafMm: number;
  /** From one hinge axis to the other. */
  readonly spineSpanMm: number;

  /** The outline of the lid's inner panel, inside the walls. */
  readonly panel: BookRect;
  /** Cell boundaries inside the grid, where the panel carries a rib. */
  readonly ribXs: readonly number[];
  readonly ribYs: readonly number[];

  readonly magnets: {
    readonly size: BookMagnetSize;
    readonly boreDiameterMm: number;
    readonly pocketDepthMm: number;
    readonly centers: readonly BookPoint[];
  };
}

function clampInt(value: number, range: { readonly min: number; readonly max: number }): number {
  if (!Number.isFinite(value)) return range.min;
  return Math.min(range.max, Math.max(range.min, Math.round(value)));
}

export function bookMagnetSize(id: string): BookMagnetSize {
  return BOOK_MAGNET_SIZES.find((size) => size.id === id) ?? BOOK_MAGNET_SIZES[0];
}

export function normalizeBookStructure(structure: Partial<BookStructure>): BookStructure {
  return {
    columns: clampInt(structure.columns ?? DEFAULT_BOOK_STRUCTURE.columns, BOOK_COLUMNS_RANGE),
    rows: clampInt(structure.rows ?? DEFAULT_BOOK_STRUCTURE.rows, BOOK_ROWS_RANGE),
    heightUnits: clampInt(
      structure.heightUnits ?? DEFAULT_BOOK_STRUCTURE.heightUnits,
      BOOK_HEIGHT_UNITS_RANGE
    ),
    magnetId: bookMagnetSize(structure.magnetId ?? DEFAULT_BOOK_STRUCTURE.magnetId).id,
    closureMagnets: structure.closureMagnets !== false,
    snapLatch: structure.snapLatch === true,
    volume: (structure.volume ?? '')
      .replace(/[\r\n]+/g, ' ')
      .trim()
      .slice(0, 12),
    halfPockets: structure.halfPockets === true,
    binMagnets: structure.binMagnets === true,
    bins: normalizeBookBins(structure.bins),
    ...normalizeBookSettings(structure),
  };
}

/** Equal knuckles, an odd count so the lid holds both ends. */
function knuckleLengths(spanMm: number, clearanceMm: number): readonly number[] {
  const wanted = Math.floor(spanMm / BOOK_HINGE_TARGET_KNUCKLE_MM);
  const count = Math.max(3, wanted % 2 === 0 ? wanted - 1 : wanted);
  const length = (spanMm - (count - 1) * clearanceMm) / count;
  return new Array<number>(count).fill(length);
}

function innerBoundaries(count: number, cellMm: number): readonly number[] {
  const lines: number[] = [];
  for (let i = 1; i < count; i++) lines.push((i - count / 2) * cellMm);
  return lines;
}

export function resolveBookPlan(
  input: Partial<BookStructure> = DEFAULT_BOOK_STRUCTURE,
  fitOverride?: BookFitProfile
): BookPlan {
  const structure = normalizeBookStructure(input);
  const fit = fitOverride ?? structure.fit;
  // Standard Gridfinity only. A custom unit would need its own floor on how
  // small a book can be, since the hinge and the magnets do not scale.
  const cell = GRIDFINITY_SPEC.GRID_SIZE;
  const step = structure.halfPockets ? 1 / HALF_BIN_SCALE : 1;
  const cellMm = cell * step;
  const unit = GRIDFINITY_SPEC.HEIGHT_UNIT;
  const cover = BOOK_COVER_THICKNESS_MM;
  const magnet = bookMagnetSize(structure.magnetId);
  const bore = magnet.diameterMm + fit.magnetBoreExtraMm;

  const halfX = (structure.columns * cell) / 2;
  const halfY = (structure.rows * cell) / 2;
  const grid: BookRect = { xMin: -halfX, xMax: halfX, yMin: -halfY, yMax: halfY };
  const cells: BookPoint[] = [];
  for (let row = 0; row < structure.rows / step; row++) {
    for (let column = 0; column < structure.columns / step; column++) {
      cells.push({ x: -halfX + (column + 0.5) * cellMm, y: -halfY + (row + 0.5) * cellMm });
    }
  }

  const margin = BOOK_INTERIOR_MARGIN_MM;
  const interior: BookRect = {
    xMin: grid.xMin - margin,
    xMax: grid.xMax + margin,
    yMin: grid.yMin - margin,
    yMax: grid.yMax + margin,
  };
  const foreEdgeWall = Math.max(
    BOOK_PAPER_WALL_MM,
    bore + BOOK_MAGNET_OUTER_SKIN_MM + BOOK_MAGNET_INNER_SKIN_MM
  );
  const pageBlock: BookRect = {
    xMin: interior.xMin - BOOK_PAPER_WALL_MM,
    xMax: interior.xMax + foreEdgeWall,
    yMin: interior.yMin - BOOK_PAPER_WALL_MM,
    yMax: interior.yMax + BOOK_PAPER_WALL_MM,
  };
  const coverRect: BookRect = {
    // The back cover's slab starts a leaf edge from the hinge axis, and the
    // page block's wall stands on that edge, clear of the turning knuckles.
    xMin: pageBlock.xMin - BOOK_HINGE_LEAF_EDGE_MM - BOOK_HINGE_AXIS_Z_MM,
    xMax: pageBlock.xMax + BOOK_COVER_OVERHANG_MM,
    yMin: pageBlock.yMin - BOOK_COVER_OVERHANG_MM,
    yMax: pageBlock.yMax + BOOK_COVER_OVERHANG_MM,
  };

  // A pocket is cut right through the grid, so its floor is the back cover. A
  // bin's foot is taller than the pocket profile and lands on that floor
  // before its flanks meet the pocket's. `bookBox.kernel.test.ts` seats a real
  // bin to hold this to the generator.
  const pocketFloor = cover;
  const gridTop = pocketFloor + GRIDFINITY_SPEC.BASEPLATE_HEIGHT;
  const binTop = pocketFloor + structure.heightUnits * unit + GRIDFINITY_SPEC.LIP_HEIGHT;
  const panelBottom = binTop + fit.padGapMm;
  const wallTop = panelBottom + BOOK_LID_PANEL_DEPTH_MM;
  const top = wallTop + cover;

  const axisX = coverRect.xMin + BOOK_HINGE_AXIS_Z_MM;
  const backAxisZ = BOOK_HINGE_AXIS_Z_MM;
  const frontAxisZ = top - BOOK_HINGE_AXIS_Z_MM;
  const hingeSpan = coverRect.yMax - coverRect.yMin;

  const magnetX = pageBlock.xMax - BOOK_MAGNET_OUTER_SKIN_MM - bore / 2;
  const magnetY = pageBlock.yMax - BOOK_MAGNET_END_INSET_MM;

  const coverLeafMm = coverRect.xMax - axisX;
  const spineSpanMm = frontAxisZ - backAxisZ;
  // A 2 mm magnet leaves solid plastic between the blind bore and back-cover inlays.
  const binMagnet = bookMagnetSize('6x2');
  const binBore = binMagnet.diameterMm + fit.magnetBoreExtraMm;
  const binMagnetCenters = structure.binMagnets
    ? cells.flatMap(({ x, y }) =>
        magnetPositionsForCell(
          { centerX: x, centerY: y, widthUnits: step, depthUnits: step },
          binBore / 2,
          cell,
          cell
        ).map(([x, y]) => ({ x, y }))
      )
    : [];

  const latch = structure.snapLatch
    ? planBookLatch(pageBlock.xMax, coverRect.xMax, axisX, wallTop, cover, fit.latchClearanceMm)
    : null;

  const shell = {
    latch,
    structure,
    fit,
    inlayDepthMm: bookInlayDepthMm(),
    textSlots: textSlots(
      coverLeafMm,
      spineSpanMm,
      hingeSpan,
      magnetY - bore / 2,
      Boolean(structure.text.title.text.trim()),
      Boolean(structure.text.author.text.trim())
    ),
    closedSizeMm: {
      x: (latch ? latch.xMax + axisX : coverRect.xMax) - coverRect.xMin,
      y: coverRect.yMax - coverRect.yMin,
      z: top,
    },
    grid,
    cellMm,
    step,
    cells,
    binMagnets: {
      centers: binMagnetCenters,
      boreDiameterMm: binBore,
      pocketDepthMm: binMagnet.heightMm + BOOK_MAGNET_POCKET_EXTRA_DEPTH_MM,
    },
    interior,
    pageBlock,
    cover: coverRect,
    coverThicknessMm: cover,
    cornerRadiusMm: BOOK_COVER_CORNER_RADIUS_MM,
    z: { pocketFloor, gridTop, binTop, panelBottom, wallTop, top },
    hinge: {
      axisX,
      backAxisZ,
      frontAxisZ,
      yStart: coverRect.yMin,
      knuckleLengths: knuckleLengths(hingeSpan, fit.knuckleGapMm),
      knuckleGapMm: fit.knuckleGapMm,
      boreDiameterMm: BOOK_HINGE_PIN_DIAMETER_MM + fit.pinBoreExtraMm,
      pinLengthMm: hingeSpan,
    },
    coverLeafMm,
    spineSpanMm,
    panel: {
      xMin: interior.xMin + fit.lidClearanceMm,
      xMax: interior.xMax - fit.lidClearanceMm,
      yMin: interior.yMin + fit.lidClearanceMm,
      yMax: interior.yMax - fit.lidClearanceMm,
    },
    ribXs: innerBoundaries(structure.columns, cell),
    ribYs: innerBoundaries(structure.rows, cell),
    magnets: {
      size: magnet,
      boreDiameterMm: bore,
      pocketDepthMm: magnet.heightMm + BOOK_MAGNET_POCKET_EXTRA_DEPTH_MM,
      centers: structure.closureMagnets
        ? [
            { x: magnetX, y: -magnetY },
            { x: magnetX, y: magnetY },
          ]
        : [],
    },
  };
  return { ...shell, jacket: resolveBookJacketPlan(shell) };
}

function textSlots(
  coverLeafMm: number,
  spineSpanMm: number,
  lengthMm: number,
  magnetNearEdgeMm: number,
  hasTitle: boolean,
  hasAuthor: boolean
): BookPlan['textSlots'] {
  // Keep inlays out of the hinge leaf, edge rounds and the lid's corner bores.
  const inset = BOOK_JACKET_MARGIN_MM;
  const lidLeft = BOOK_HINGE_LEAF_EDGE_MM + inset;
  const lidRight = coverLeafMm - inset;
  const nearEnd = Math.min(lengthMm / 2 - inset, magnetNearEdgeMm - inset);
  const hasBoth = hasTitle && hasAuthor;
  const frontSlot = (yMin: number, yMax: number): BookTextSlot => ({
    widthMm: lidRight - lidLeft,
    heightMm: yMax - yMin,
    center: { x: (lidLeft + lidRight) / 2, y: (yMin + yMax) / 2 },
    angleDeg: 0,
  });
  return {
    title: frontSlot(-nearEnd, hasBoth ? 0 : nearEnd),
    author: frontSlot(hasBoth ? inset : -nearEnd, nearEnd),
    spineText: {
      widthMm: lengthMm - 2 * inset,
      heightMm: spineSpanMm - 2 * (BOOK_HINGE_LEAF_EDGE_MM + inset),
      center: { x: -spineSpanMm / 2, y: 0 },
      angleDeg: 90,
    },
  };
}

/** Each printed piece's footprint on the bed, about its own origin. */
export function bookPrintFootprints(plan: BookPlan): { readonly [P in BookPieceId]: BookRect } {
  const yMin = -plan.cover.yMax;
  const yMax = -plan.cover.yMin;
  // A knuckle reaches past its axis to the flat that lies in the next piece's outer face.
  const reach = BOOK_HINGE_AXIS_Z_MM;
  return {
    base: plan.latch
      ? {
          ...plan.cover,
          xMax: Math.max(plan.cover.xMax, ...plan.latch.catch.points.map(([x]) => x)),
        }
      : plan.cover,
    spine: { xMin: -plan.spineSpanMm - reach, xMax: reach, yMin, yMax },
    lid: { xMin: -reach, xMax: plan.latch?.xMax ?? plan.coverLeafMm, yMin, yMax },
  };
}
