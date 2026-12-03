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

/** The round on every outer and inner edge of the covers and the spine. */
export const BOOK_EDGE_RADIUS_MM = 0.8;
/** The round on the hinge: each knuckle's ends, and the leaf edge beside a knuckle. */
export const BOOK_HINGE_EDGE_RADIUS_MM = 0.5;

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

export const BOOK_HINGE_TARGET_KNUCKLE_MM = 18;
