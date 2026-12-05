import { TEXT_FONT_FAMILIES } from './bin';
import type { TextFontFamily } from './bin';
import type { BookToolhead } from './book';

export const BOOK_FONTS = [
  ...TEXT_FONT_FAMILIES,
  'source-serif',
  'source-serif-italic',
  'lilita-one',
] as const;

export const BOOK_FACES = ['backCover', 'spine', 'frontCover'] as const;
export type BookFace = (typeof BOOK_FACES)[number];

export interface BookPlacement {
  readonly face: BookFace;
  /** Percent of the travel between the two safe edges, after allowing for the artwork size. */
  readonly x: number;
  readonly y: number;
  readonly turn: 0 | 90;
}

export interface BookArtPoint {
  readonly x: number;
  readonly y: number;
}

/** Closed rings, with vertices in jacket reading order (+Y down). */
export interface BookArtRegion {
  readonly outer: BookArtPoint[];
  readonly holes: BookArtPoint[][];
}

export interface BookLettering {
  readonly text: string;
  readonly capHeightMm: number;
  readonly font?: TextFontFamily;
}

export const BOOK_MARKS = ['frame', 'guards', 'rule'] as const;
export type BookMark = (typeof BOOK_MARKS)[number];

export type BookDecoration = BookPlacement & { readonly toolhead: BookToolhead } & (
    | ({ readonly kind: 'text' } & BookLettering)
    | {
        readonly kind: 'art';
        readonly sizeMm: number;
        readonly regions: BookArtRegion[];
        readonly acceptedDetailLoss?: boolean;
      }
    | BookPanelDecoration
    | { readonly kind: BookMark; readonly scale: number }
  );

export interface BookPanelDecoration extends BookPlacement {
  readonly kind: 'panel';
  readonly face: Exclude<BookFace, 'spine'>;
  readonly toolhead: BookToolhead;
  readonly outlineToolhead: BookToolhead;
  readonly widthMm: number;
  readonly heightMm: number;
  readonly radiusMm: number;
  readonly outlineMm: number;
}

export interface BookJacket {
  readonly decorations: BookDecoration[];
  readonly bands: BookToolhead | null;
  readonly pageTexture: boolean;
}

export const BOOK_DECORATION_LIMIT = 16;
export {
  BOOK_ART_MAX_MM,
  BOOK_ART_REGION_LIMIT,
  BOOK_ART_VERTEX_LIMIT,
} from '@/shared/constants/bookArtwork';
export const EMPTY_BOOK_JACKET: BookJacket = { decorations: [], bands: null, pageTexture: false };
