import { EMPTY_BOOK_JACKET } from './bookJacket';
import type { BookJacket, BookLettering, BookPlacement } from './bookJacket';
import { DEFAULT_BOOK_FIT_PROFILE } from '@/shared/constants/bookFit';
import type { BookFitProfile } from '@/shared/constants/bookFit';

export const BOOK_TOOLHEADS = [1, 2, 3, 4] as const;
export type BookToolhead = (typeof BOOK_TOOLHEADS)[number];

export const BOOK_SHELL_ROLES = [
  'backCover',
  'pageBlock',
  'frontCover',
  'lidPanel',
  'spine',
] as const;
export type BookShellRole = (typeof BOOK_SHELL_ROLES)[number];
export const BOOK_TEXT_ROLES = ['title', 'author', 'spineText'] as const;
export type BookTextRole = (typeof BOOK_TEXT_ROLES)[number];
export type BookFixedRole = BookShellRole | BookTextRole;
export type BookBodyRole = BookFixedRole | 'bands' | `jacket:${number}` | `outline:${number}`;

export interface BookTextSetting extends BookLettering {
  readonly placement?: BookPlacement;
}

export function bookSpineLabel(book: BookStructure): string {
  return [book.text.spineText.text.trim(), book.volume].filter(Boolean).join(' · ');
}

export const BOOK_TEXT_MAX_LENGTH = 80;
export const BOOK_TEXT_CAP_RANGE = { min: 1, max: 48 } as const;

/** A slot on the pocket grid, measured from the tail and spine edges. */
export interface BookBin {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly label: string;
  readonly toolhead: BookToolhead;
}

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
  readonly closureMagnets: boolean;
  readonly snapLatch: boolean;
  readonly volume: string;
  readonly fit: BookFitProfile;
  readonly colors: Readonly<Record<BookToolhead, string>>;
  readonly toolheads: Readonly<Record<BookFixedRole, BookToolhead>>;
  readonly text: Readonly<Record<BookTextRole, BookTextSetting>>;
  readonly jacket: BookJacket;
  readonly halfPockets: boolean;
  readonly binMagnets: boolean;
  readonly bins: BookBin[];
}

export const BOOK_STRUCTURE_KEYS = [
  'columns',
  'rows',
  'heightUnits',
  'magnetId',
  'closureMagnets',
  'snapLatch',
  'volume',
  'fit',
  'colors',
  'toolheads',
  'text',
  'jacket',
  'halfPockets',
  'binMagnets',
  'bins',
] as const satisfies readonly (keyof BookStructure)[];

export const BOOK_COLUMNS_RANGE = { min: 1, max: 6 } as const;
export const BOOK_ROWS_RANGE = { min: 1, max: 7 } as const;
export const BOOK_HEIGHT_UNITS_RANGE = { min: 3, max: 9 } as const;

export const LEGACY_BOOK_TOOLHEADS: BookStructure['toolheads'] = {
  backCover: 1,
  pageBlock: 1,
  frontCover: 1,
  lidPanel: 1,
  spine: 1,
  title: 1,
  author: 1,
  spineText: 1,
};

export const DEFAULT_BOOK_STRUCTURE: BookStructure = {
  columns: 2,
  rows: 3,
  heightUnits: 4,
  magnetId: '4x3',
  closureMagnets: true,
  snapLatch: false,
  volume: '',
  fit: DEFAULT_BOOK_FIT_PROFILE,
  jacket: EMPTY_BOOK_JACKET,
  halfPockets: false,
  binMagnets: false,
  bins: [],
  colors: { 1: '#3d5a80', 2: '#e9e1cd', 3: '#f7f2e8', 4: '#d9a441' },
  toolheads: {
    backCover: 1,
    pageBlock: 2,
    frontCover: 1,
    lidPanel: 2,
    spine: 1,
    title: 3,
    author: 3,
    spineText: 3,
  },
  text: {
    title: { text: '', capHeightMm: 8 },
    author: { text: '', capHeightMm: 6 },
    spineText: { text: '', capHeightMm: 6 },
  },
};

/** A book box as the designer stores it. */
export type BookItemStructure = BookStructure & {
  readonly kind: 'book';
  readonly schemaVersion: 1;
};

/** The three pieces a book prints as. A filament pin joins the spine to each cover. */
export type BookPieceId = 'base' | 'spine' | 'lid';

/** Bodies that move as one. Each printed piece is one. */
export type BookRigidGroup = BookPieceId;

/** One solid body of a book: what it is, what it prints with and what it moves with. */
export interface BookBodyInfo {
  readonly role: BookBodyRole;
  readonly piece: BookPieceId;
  readonly group: BookRigidGroup;
  /** One-based. */
  readonly toolhead: BookToolhead;
}
