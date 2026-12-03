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
/** The pin is a 45° frustum, so it and its socket print without support on a horizontal axis. */
export const BOOK_HINGE_PIN_BASE_RADIUS_MM = 1.5;
export const BOOK_HINGE_PIN_TIP_RADIUS_MM = 0.4;
/** Room between a turning knuckle and the other leaf's edge. Not a bearing surface. */
export const BOOK_HINGE_SWING_GAP_MM = 0.5;
/** Each leaf's edge stands this far from the axis; only its own knuckles reach across. */
export const BOOK_HINGE_LEAF_EDGE_MM = BOOK_HINGE_KNUCKLE_RADIUS_MM + BOOK_HINGE_SWING_GAP_MM;
/**
 * 45° relief on the bed edge of every knuckle face. The first layer is squashed
 * wider than modelled, and two faces a hinge clearance apart would weld there.
 */
export const BOOK_HINGE_FOOT_RELIEF_MM = 0.5;

/** A sliding dovetail whose flanks stand 60° from the joint face, which prints unsupported in both parts. */
export const BOOK_DOVETAIL_DEPTH_MM = 2;
export const BOOK_DOVETAIL_NECK_WIDTH_MM = 4;
export const BOOK_DOVETAIL_FLANK_DEG = 60;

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

/** A magnet pocket is this much deeper than its magnet, so the magnet sits just under the face. */
export const BOOK_MAGNET_POCKET_EXTRA_DEPTH_MM = 0.2;

/** Clearances the Book Fit Kit prints side by side, loosest last. */
export const BOOK_FIT_HINGE_LADDER_MM: readonly number[] = [0.2, 0.25, 0.3, 0.35, 0.4];
export const BOOK_FIT_DOVETAIL_LADDER_MM: readonly number[] = [0.1, 0.15, 0.2, 0.25, 0.3];
/** Added to the magnet's diameter. */
export const BOOK_FIT_MAGNET_BORE_LADDER_MM: readonly number[] = [-0.1, 0, 0.1, 0.2];

/** One printer's mating clearances, read off its Book Fit Kit. */
export interface BookFitProfile {
  readonly hingeClearanceMm: number;
  readonly dovetailClearanceMm: number;
  /** Added to the magnet's diameter. */
  readonly magnetBoreExtraMm: number;
  /** Between the lid's inner panel and each wall it drops inside. */
  readonly lidClearanceMm: number;
  /** Between the lid's inner panel and the top of the tallest bin. */
  readonly padGapMm: number;
}

/**
 * The Snapmaker U1 in PLA on its standard 0.4 mm profile. The first three were
 * read off a printed Fit Kit. The lid's two have no coupon and are estimates
 * until a whole book has been printed.
 */
export const DEFAULT_BOOK_FIT_PROFILE: BookFitProfile = {
  hingeClearanceMm: 0.2,
  dovetailClearanceMm: 0.15,
  magnetBoreExtraMm: 0.2,
  lidClearanceMm: 0.3,
  padGapMm: 0.5,
};

/**
 * The finest bed-face inlay a 0.4 mm nozzle prints clean, given the inks print
 * before the body around them: capitals this tall, in a regular or a bold face,
 * and lines and gaps this wide. Text gives out before its strokes do.
 */
export const BOOK_INLAY_MIN_CAP_HEIGHT_MM = 6;
export const BOOK_INLAY_MIN_LINE_MM = 0.6;
