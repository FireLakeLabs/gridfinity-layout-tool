import type { BookBody, BookPiece } from './bookTypes';

export type BookFitKitKind = 'mechanical' | 'color';

export interface BookFitKitOptions {
  readonly nozzleSizeMm?: number;
  /** The slicer's first and later layer heights. An inlay is three layers deep. */
  readonly firstLayerMm?: number;
  readonly layerMm?: number;
}

export type BookFitBody = BookBody;
export type BookFitPiece = BookPiece;
