/**
 * Every dimension of a book box, derived in one place. The worker builds
 * solids from this and nothing else, so a readout and the printed part cannot
 * disagree.
 *
 * Assembled frame: the book lies closed on its back cover. Z is up from the
 * back cover's outer face. The pocket grid is centred on the origin in XY. The
 * spine is on −X, the fore-edge on +X, the head on +Y.
 *
 * Hinge frame, in which the lid and the spine are built and printed: the two
 * lie flat side by side, outer faces on the bed, with the hinge axis along Y
 * on x = 0. The lid is on +X and the spine on −X. A point of the closed lid at
 * assembled (x, y, z) prints at (x − axisX, −y, top − z). A point of the spine
 * prints at (z − axisZ, −y, x − spine.outerX).
 */

import {
  BOOK_COVER_THICKNESS_MM,
  BOOK_HINGE_AXIS_Z_MM,
  BOOK_HINGE_LEAF_EDGE_MM,
  BOOK_MAGNET_POCKET_EXTRA_DEPTH_MM,
  BOOK_MAGNET_SIZES,
  DEFAULT_BOOK_FIT_PROFILE,
} from '@/shared/constants/bookFit';
import type { BookFitProfile, BookMagnetSize } from '@/shared/constants/bookFit';
import {
  BOOK_COVER_CORNER_RADIUS_MM,
  BOOK_COVER_OVERHANG_MM,
  BOOK_HINGE_END_INSET_MM,
  BOOK_HINGE_TARGET_KNUCKLE_MM,
  BOOK_INTERIOR_MARGIN_MM,
  BOOK_LID_PANEL_DEPTH_MM,
  BOOK_MAGNET_END_INSET_MM,
  BOOK_MAGNET_INNER_SKIN_MM,
  BOOK_MAGNET_OUTER_SKIN_MM,
  BOOK_PAPER_WALL_MM,
  BOOK_RAIL_BELOW_SPINE_EDGE_MM,
  BOOK_RAIL_END_INSET_MM,
  BOOK_RAIL_MAX_PITCH_MM,
  BOOK_SNAP_BARB_HEIGHT_MM,
  BOOK_SNAP_CATCH_BELOW_WALL_TOP_MM,
  BOOK_SNAP_ROOT_ABOVE_GRID_MM,
  BOOK_SPINE_FOOT_GAP_MM,
} from '@/shared/constants/bookShell';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import {
  BOOK_COLUMNS_RANGE,
  BOOK_HEIGHT_UNITS_RANGE,
  BOOK_ROWS_RANGE,
  DEFAULT_BOOK_STRUCTURE,
} from '@/shared/types/book';
import type { BookStructure } from '@/shared/types/book';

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

export interface BookPlan {
  readonly structure: BookStructure;
  readonly fit: BookFitProfile;
  /** Closed, outside: spine to fore-edge, tail to head, back cover to front. */
  readonly closedSizeMm: { readonly x: number; readonly y: number; readonly z: number };

  readonly grid: BookRect;
  readonly cells: readonly BookPoint[];
  /** The cavity the bins stand in. */
  readonly interior: BookRect;
  /** The walls' outer faces. The fore-edge wall is the thick one: it holds the magnets. */
  readonly pageBlock: BookRect;
  /** Both covers' outline. The back cover fills it; the lid starts at the hinge. */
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

  readonly hinge: {
    readonly axisX: number;
    readonly axisZ: number;
    /** In the hinge frame. */
    readonly yStart: number;
    readonly knuckleLengths: readonly number[];
    readonly clearanceMm: number;
  };
  /** Each leaf's reach from the hinge axis, the width `buildHingedLeaf` takes. */
  readonly lidLeafMm: number;
  readonly spineLeafMm: number;
  readonly spine: {
    readonly outerX: number;
    /** Also the page block wall's outer face, which the spine lies against. */
    readonly innerX: number;
    readonly bottomZ: number;
  };

  /** The outline of the lid's inner panel, inside the walls. */
  readonly panel: BookRect;
  /** Cell boundaries inside the grid, where the panel carries a rib. */
  readonly ribXs: readonly number[];
  readonly ribYs: readonly number[];

  /** Dovetail rails on the page block's spine wall. */
  readonly rails: {
    readonly ys: readonly number[];
    readonly bottomZ: number;
    readonly topZ: number;
  };
  readonly snaps: {
    readonly ys: readonly number[];
    readonly rootZ: number;
    /** The pocket's roof, which the barb's flat top stops under. */
    readonly catchZ: number;
    /** Strain at the arm's root while the barb passes. */
    readonly strain: number;
  };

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
  };
}

/** Equal knuckles, an odd count so the lid holds both ends. */
function knuckleLengths(spanMm: number, clearanceMm: number): readonly number[] {
  const wanted = Math.floor(spanMm / BOOK_HINGE_TARGET_KNUCKLE_MM);
  const count = Math.max(3, wanted % 2 === 0 ? wanted - 1 : wanted);
  const length = (spanMm - (count - 1) * clearanceMm) / count;
  return new Array<number>(count).fill(length);
}

/**
 * Rails and snap arms alternate along the spine wall, a rail at each end, as
 * many as keep neighbours within the rail pitch.
 */
function spineWallSlots(yMin: number, yMax: number): { rails: number[]; snaps: number[] } {
  const first = yMin + BOOK_RAIL_END_INSET_MM;
  const span = yMax - yMin - 2 * BOOK_RAIL_END_INSET_MM;
  const steps = Math.max(2, 2 * Math.ceil(span / (2 * BOOK_RAIL_MAX_PITCH_MM)));
  const rails: number[] = [];
  const snaps: number[] = [];
  for (let i = 0; i <= steps; i++) {
    (i % 2 === 0 ? rails : snaps).push(first + (i * span) / steps);
  }
  return { rails, snaps };
}

function innerBoundaries(count: number, cellMm: number): readonly number[] {
  const lines: number[] = [];
  for (let i = 1; i < count; i++) lines.push((i - count / 2) * cellMm);
  return lines;
}

export function resolveBookPlan(
  input: Partial<BookStructure> = DEFAULT_BOOK_STRUCTURE,
  fit: BookFitProfile = DEFAULT_BOOK_FIT_PROFILE
): BookPlan {
  const structure = normalizeBookStructure(input);
  // Standard Gridfinity only. A custom unit would need its own floor on how
  // small a book can be, since the rails, catch and hinge do not scale.
  const cell = GRIDFINITY_SPEC.GRID_SIZE;
  const unit = GRIDFINITY_SPEC.HEIGHT_UNIT;
  const cover = BOOK_COVER_THICKNESS_MM;
  const magnet = bookMagnetSize(structure.magnetId);
  const bore = magnet.diameterMm + fit.magnetBoreExtraMm;

  const halfX = (structure.columns * cell) / 2;
  const halfY = (structure.rows * cell) / 2;
  const grid: BookRect = { xMin: -halfX, xMax: halfX, yMin: -halfY, yMax: halfY };
  const cells: BookPoint[] = [];
  for (let row = 0; row < structure.rows; row++) {
    for (let column = 0; column < structure.columns; column++) {
      cells.push({ x: -halfX + (column + 0.5) * cell, y: -halfY + (row + 0.5) * cell });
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
    // The spine is as thick as a cover and stands on the back cover's edge.
    xMin: pageBlock.xMin - cover,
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
  const axisZ = top - BOOK_HINGE_AXIS_Z_MM;
  const hingeSpan = coverRect.yMax - coverRect.yMin - 2 * BOOK_HINGE_END_INSET_MM;
  const spineBottomZ = cover + BOOK_SPINE_FOOT_GAP_MM;

  const slots = spineWallSlots(pageBlock.yMin, pageBlock.yMax);
  const rootZ = gridTop + BOOK_SNAP_ROOT_ABOVE_GRID_MM;
  const catchZ = wallTop - BOOK_SNAP_CATCH_BELOW_WALL_TOP_MM;
  const armLength = catchZ - rootZ;

  const magnetX = pageBlock.xMax - BOOK_MAGNET_OUTER_SKIN_MM - bore / 2;
  const magnetY = pageBlock.yMax - BOOK_MAGNET_END_INSET_MM;

  return {
    structure,
    fit,
    closedSizeMm: {
      x: coverRect.xMax - coverRect.xMin,
      y: coverRect.yMax - coverRect.yMin,
      z: top,
    },
    grid,
    cells,
    interior,
    pageBlock,
    cover: coverRect,
    coverThicknessMm: cover,
    cornerRadiusMm: BOOK_COVER_CORNER_RADIUS_MM,
    z: { pocketFloor, gridTop, binTop, panelBottom, wallTop, top },
    hinge: {
      axisX,
      axisZ,
      yStart: -coverRect.yMax + BOOK_HINGE_END_INSET_MM,
      knuckleLengths: knuckleLengths(hingeSpan, fit.hingeClearanceMm),
      clearanceMm: fit.hingeClearanceMm,
    },
    lidLeafMm: coverRect.xMax - axisX,
    spineLeafMm: axisZ - spineBottomZ,
    spine: { outerX: coverRect.xMin, innerX: pageBlock.xMin, bottomZ: spineBottomZ },
    panel: {
      xMin: interior.xMin + fit.lidClearanceMm,
      xMax: interior.xMax - fit.lidClearanceMm,
      yMin: interior.yMin + fit.lidClearanceMm,
      yMax: interior.yMax - fit.lidClearanceMm,
    },
    ribXs: innerBoundaries(structure.columns, cell),
    ribYs: innerBoundaries(structure.rows, cell),
    rails: {
      ys: slots.rails,
      bottomZ: cover,
      topZ: axisZ - BOOK_HINGE_LEAF_EDGE_MM - BOOK_RAIL_BELOW_SPINE_EDGE_MM,
    },
    snaps: {
      ys: slots.snaps,
      rootZ,
      catchZ,
      strain: (1.5 * BOOK_PAPER_WALL_MM * BOOK_SNAP_BARB_HEIGHT_MM) / (armLength * armLength),
    },
    magnets: {
      size: magnet,
      boreDiameterMm: bore,
      pocketDepthMm: magnet.heightMm + BOOK_MAGNET_POCKET_EXTRA_DEPTH_MM,
      centers: [
        { x: magnetX, y: -magnetY },
        { x: magnetX, y: magnetY },
      ],
    },
  };
}

/** The two printed pieces' footprints on the bed, each about its own origin. */
export function bookPrintFootprints(plan: BookPlan): {
  readonly base: BookRect;
  readonly lidAndSpine: BookRect;
} {
  return {
    base: plan.cover,
    lidAndSpine: {
      xMin: -plan.spineLeafMm,
      xMax: plan.lidLeafMm,
      yMin: -plan.cover.yMax,
      yMax: -plan.cover.yMin,
    },
  };
}
