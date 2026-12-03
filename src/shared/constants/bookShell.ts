/**
 * Book box body dimensions. All lengths in mm, all this project's own.
 * Mating clearances are not here: they belong to a printer and live in
 * `BookFitProfile`.
 */

export const BOOK_PAPER_WALL_MM = 2.4;
/** How far both covers and the spine stand proud of the page block at head, tail and fore-edge. */
export const BOOK_COVER_OVERHANG_MM = 2;
export const BOOK_COVER_CORNER_RADIUS_MM = 3;
/** Between the pocket grid's edge and each wall. A bin already stands 0.25 mm inside its cell. */
export const BOOK_INTERIOR_MARGIN_MM = 0.25;

/** Plastic left round a magnet bore in the fore-edge wall, toward the outside and toward the bins. */
export const BOOK_MAGNET_OUTER_SKIN_MM = 1;
export const BOOK_MAGNET_INNER_SKIN_MM = 0.8;
/** A magnet's centre stands this far in from the page block's head or tail face. */
export const BOOK_MAGNET_END_INSET_MM = 8;

/** The lid's inner panel drops this far inside the walls. Its underside is what holds the bins down. */
export const BOOK_LID_PANEL_DEPTH_MM = 1.2;
export const BOOK_LID_PANEL_RING_MM = 3;
/** A rib runs along every cell boundary, wide enough to bear on both neighbours' rims. */
export const BOOK_LID_PANEL_RIB_MM = 6;

export const BOOK_HINGE_END_INSET_MM = 2;
export const BOOK_HINGE_TARGET_KNUCKLE_MM = 18;

/** A rail stops this far below the spine's hinge edge, so its groove ends in solid slab. */
export const BOOK_RAIL_BELOW_SPINE_EDGE_MM = 4;
/** The first and last rail stand this far in from the page block's head and tail faces. */
export const BOOK_RAIL_END_INSET_MM = 14;
export const BOOK_RAIL_MAX_PITCH_MM = 40;

/**
 * The spine's catch. A strip of the page block's spine wall is slit free on
 * both sides and bends inward as the spine slides down, until a barb on the
 * spine drops into a pocket in the strip. The pocket's roof is a bridge, the
 * one flat surface facing down that an upright print can make, so the barb's
 * flat top cannot ride out from under it.
 */
export const BOOK_SNAP_ARM_WIDTH_MM = 8;
export const BOOK_SNAP_SLIT_MM = 1;
/** The arm is free from this far above the pocket grid to the wall's top. */
export const BOOK_SNAP_ROOT_ABOVE_GRID_MM = 1.5;
/** Leaves a beam above the pocket that clears the hinge barrel's relief. */
export const BOOK_SNAP_CATCH_BELOW_WALL_TOP_MM = 4;
export const BOOK_SNAP_BARB_HEIGHT_MM = 0.7;
export const BOOK_SNAP_BARB_FLAT_MM = 0.6;
/** The barb's leading ramp, measured from the spine's face. */
export const BOOK_SNAP_BARB_RAMP_DEG = 30;
export const BOOK_SNAP_BARB_WIDTH_MM = 4.4;
export const BOOK_SNAP_POCKET_WIDTH_MM = 5;
export const BOOK_SNAP_POCKET_DEPTH_MM = 1.2;
/**
 * Between the barb's flat top and the pocket's roof. A bridge sags and a
 * slicer rounds it down to a layer, and a barb that cannot get under its roof
 * holds the spine up off its seat.
 */
export const BOOK_SNAP_ROOF_GAP_MM = 0.4;
/** Between the seated spine's lower edge and the back cover it stops on. */
export const BOOK_SPINE_FOOT_GAP_MM = 0.2;
/** Strain at the arm's root while the barb passes. PLA across its layers cracks a little above this. */
export const BOOK_SNAP_MAX_STRAIN = 0.01;
