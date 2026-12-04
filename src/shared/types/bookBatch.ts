import type { BookBin, BookItemStructure, BookPieceId } from './book';

export interface BatchBook {
  readonly name: string;
  readonly structure: BookItemStructure;
}

export type BatchPart = { readonly piece: BookPieceId } | { readonly bin: BookBin };

export type BookBatchPlacement = BatchPart & {
  readonly book: number;
  readonly x: number;
  readonly y: number;
  readonly quarterTurns: 0 | 1;
};
