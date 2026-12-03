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

export const BOOK_STRUCTURE_KEYS = [
  'columns',
  'rows',
  'heightUnits',
  'magnetId',
] as const satisfies readonly (keyof BookStructure)[];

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

/** A book box as the designer stores it. */
export type BookItemStructure = BookStructure & {
  readonly kind: 'book';
  readonly schemaVersion: 1;
};

/** The two pieces a book prints as. The lid and spine are one, joined by the captive hinge. */
export type BookPieceId = 'base' | 'lidAndSpine';

/** Bodies that move as one: the lid turns on the hinge, the spine slides onto the base. */
export type BookRigidGroup = 'base' | 'spine' | 'lid';

export type BookBodyRole = 'backCover' | 'pageBlock' | 'frontCover' | 'lidPanel' | 'spine';

/** One solid body of a book: what it is, what it prints with and what it moves with. */
export interface BookBodyInfo {
  readonly role: BookBodyRole;
  readonly piece: BookPieceId;
  readonly group: BookRigidGroup;
  /** One-based. */
  readonly toolhead: number;
}
