/**
 * Book box mechanism dimensions, and the fit ladders the Book Fit Kit sweeps.
 * All lengths in mm. These are this project's own numbers, tuned on test
 * prints; none is taken from another maker's model.
 */

export const BOOK_COVER_THICKNESS_MM = 4;

/**
 * A bed-face inlay is whole layers deep. A slicer assigns each layer to one
 * body by the layer's mid-height, so any other depth is rounded to a layer
 * boundary anyway, and the color change then lands a layer away from where the
 * model put it.
 */
export function bookInlayDepthMm(firstLayerMm = 0.25, layerMm = 0.2, layers = 3): number {
  return firstLayerMm + (layers - 1) * layerMm;
}

export const BOOK_HINGE_KNUCKLE_RADIUS_MM = 3;
/**
 * How far the hinge axis sits below one knuckle radius above the bed. The
 * knuckle then meets the bed on a flat this deep instead of a tangent line,
 * which neither sticks nor prints cleanly.
 */
export const BOOK_HINGE_BED_FLAT_MM = 0.6;
export const BOOK_HINGE_AXIS_Z_MM = BOOK_HINGE_KNUCKLE_RADIUS_MM - BOOK_HINGE_BED_FLAT_MM;
/** Room between a turning knuckle and the other leaf's edge. Not a bearing surface. */
export const BOOK_HINGE_SWING_GAP_MM = 0.5;
/** Each leaf's edge stands this far from the axis; only its own knuckles reach across. */
export const BOOK_HINGE_LEAF_EDGE_MM = BOOK_HINGE_KNUCKLE_RADIUS_MM + BOOK_HINGE_SWING_GAP_MM;

/** A hinge pin is a length of 1.75 mm filament. */
export const BOOK_HINGE_PIN_DIAMETER_MM = 1.75;
/**
 * The pin's seat. Over this length at the tail the bore narrows to the end
 * diameter, and the pin wedges wherever the printed bore meets it, so the seat
 * needs no fit of its own. The narrow end comes out through the knuckle's
 * face, where a wire pushes the pin back out.
 */
export const BOOK_HINGE_PIN_SEAT_LENGTH_MM = 8;
export const BOOK_HINGE_PIN_SEAT_END_DIAMETER_MM = 1.2;
/** A funnel at the bore's mouth, so the pin finds it and a cut end sits below the face. */
export const BOOK_HINGE_PIN_LEAD_IN_MM = 0.5;

export interface BookMagnetSize {
  readonly id: string;
  readonly diameterMm: number;
  readonly heightMm: number;
}

/** Closure magnets a book can take. The first is the default. */
export const BOOK_MAGNET_SIZES: readonly BookMagnetSize[] = [
  { id: '4x3', diameterMm: 4, heightMm: 3 },
  { id: '6x2', diameterMm: 6, heightMm: 2 },
  { id: '6x3', diameterMm: 6, heightMm: 3 },
];

export const BOOK_BIN_MAGNET_ID = '6x2';
/** A magnet pocket is this much deeper than its magnet, so the magnet sits just under the face. */
export const BOOK_MAGNET_POCKET_EXTRA_DEPTH_MM = 0.2;

/** Added to the pin's diameter. The Book Fit Kit prints these side by side, loosest last. */
export const BOOK_FIT_PIN_BORE_LADDER_MM: readonly number[] = [0.05, 0.15, 0.25, 0.35, 0.45];
/** Added to the magnet's diameter. */
export const BOOK_FIT_MAGNET_BORE_LADDER_MM: readonly number[] = [-0.1, 0, 0.1, 0.2];

/** Resting clearance, ordered from deepest to shallowest engagement. */
export const BOOK_FIT_LATCH_LADDER_MM: readonly number[] = [0.15, 0.25, 0.35, 0.5];

/** One printer's mating clearances, read off its Book Fit Kit. */
export interface BookFitProfile {
  /** Between the facing ends of two knuckles. */
  readonly knuckleGapMm: number;
  /** Added to the pin's diameter in every bore the pin slides through. */
  readonly pinBoreExtraMm: number;
  /** Added to the magnet's diameter. */
  readonly magnetBoreExtraMm: number;
  /** Between the lid's inner panel and each wall it drops inside. */
  readonly lidClearanceMm: number;
  /** Between the lid's inner panel and the top of the tallest bin. */
  readonly padGapMm: number;
  /** Resting gap alongside the latch catch. Increasing it reduces tooth engagement. */
  readonly latchClearanceMm: number;
}

export const BOOK_FIT_RANGES = {
  knuckleGapMm: { min: 0.1, max: 0.5 },
  pinBoreExtraMm: { min: 0.05, max: 0.55 },
  magnetBoreExtraMm: { min: -0.1, max: 0.4 },
  lidClearanceMm: { min: 0.1, max: 0.8 },
  padGapMm: { min: 0.2, max: 1.5 },
  latchClearanceMm: { min: 0.15, max: 0.5 },
} as const satisfies Record<keyof BookFitProfile, { min: number; max: number }>;

export const BOOK_FIT_KEYS = Object.keys(BOOK_FIT_RANGES) as (keyof BookFitProfile)[];

/** The Snapmaker U1 in PLA on its standard 0.4 mm profile. */
export const DEFAULT_BOOK_FIT_PROFILE: BookFitProfile = {
  knuckleGapMm: 0.2,
  pinBoreExtraMm: 0.15,
  magnetBoreExtraMm: 0.2,
  lidClearanceMm: 0.3,
  padGapMm: 0.5,
  latchClearanceMm: 0.25,
};

/**
 * The finest bed-face inlay a 0.4 mm nozzle prints clean, given the inks print
 * before the body around them: capitals this tall, in a regular or a bold face,
 * and lines and gaps this wide. Text gives out before its strokes do.
 */
export const BOOK_INLAY_MIN_CAP_HEIGHT_MM = 6;
export const BOOK_INLAY_MIN_LINE_MM = 0.6;
