/** A book box: a hinged case shaped like a hardback, holding Gridfinity bins. */
export interface BookStructure {
  /** Cells from the spine to the fore-edge. */
  readonly columns: number;
  /** Cells from tail to head, along the spine. */
  readonly rows: number;
  /** The tallest bin the book closes over, in height units, its stacking lip included. */
  readonly heightUnits: number;
  /** An id from `BOOK_MAGNET_SIZES`. */
  readonly magnetId: string;
}

export const BOOK_COLUMNS_RANGE = { min: 1, max: 6 } as const;
export const BOOK_ROWS_RANGE = { min: 1, max: 7 } as const;
/** Below 3U the spine's snap arm is too short to bend without cracking. */
export const BOOK_HEIGHT_UNITS_RANGE = { min: 3, max: 9 } as const;

export const DEFAULT_BOOK_STRUCTURE: BookStructure = {
  columns: 2,
  rows: 3,
  heightUnits: 4,
  magnetId: '4x3',
};
