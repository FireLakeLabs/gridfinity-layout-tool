import { bookItemStructure } from '@/shared/items/book/descriptor';
import {
  BOOK_COLUMNS_RANGE,
  BOOK_HEIGHT_UNITS_RANGE,
  BOOK_ROWS_RANGE,
  DEFAULT_BOOK_STRUCTURE,
} from '@/shared/types/book';
import { BOOK_DECORATION_LIMIT } from '@/shared/types/bookJacket';
import type { BookDecoration } from '@/shared/types/bookJacket';

export const FULL_BOOK_BED = { x: 350, y: 350 };

export function fullBookFixture() {
  const decorations: BookDecoration[] = [
    { face: 'frontCover', x: 50, y: 50, turn: 0, kind: 'frame', scale: 95, toolhead: 4 },
    { face: 'backCover', x: 50, y: 50, turn: 0, kind: 'guards', scale: 96, toolhead: 4 },
  ];
  for (let index = 0; decorations.length < BOOK_DECORATION_LIMIT; index++) {
    decorations.push({
      kind: 'art',
      face: 'backCover',
      x: [15, 38, 62, 85][index % 4],
      y: 16 + Math.floor(index / 4) * 22,
      turn: index % 2 ? 90 : 0,
      toolhead: index % 2 ? 4 : 3,
      sizeMm: 18,
      regions: [
        {
          outer: [
            { x: 0, y: 0.5 },
            { x: 0.5, y: 0 },
            { x: 1, y: 0.5 },
            { x: 0.5, y: 1 },
          ],
          holes: [
            [
              { x: 0.25, y: 0.5 },
              { x: 0.5, y: 0.25 },
              { x: 0.75, y: 0.5 },
              { x: 0.5, y: 0.75 },
            ],
          ],
        },
      ],
    });
  }
  return bookItemStructure({
    columns: BOOK_COLUMNS_RANGE.max,
    rows: BOOK_ROWS_RANGE.max,
    heightUnits: BOOK_HEIGHT_UNITS_RANGE.max,
    halfPockets: true,
    binMagnets: true,
    snapLatch: true,
    magnetId: '6x2',
    volume: 'VII',
    colors: { 1: '#23415d', 2: '#d6bb90', 3: '#faf6ec', 4: '#d8a63e' },
    toolheads: { ...DEFAULT_BOOK_STRUCTURE.toolheads, author: 4 },
    fit: { ...DEFAULT_BOOK_STRUCTURE.fit, latchClearanceMm: 0.3, pinBoreExtraMm: 0.2 },
    jacket: { bands: 4, pageTexture: true, decorations },
    text: {
      title: {
        text: 'Atlas',
        font: 'source-serif',
        capHeightMm: 12,
        placement: { face: 'frontCover', x: 50, y: 35, turn: 0 },
      },
      author: { text: 'Field guide', font: 'atkinson-bold', capHeightMm: 10 },
      spineText: { text: 'Atlas', font: 'source-serif-italic', capHeightMm: 10 },
    },
    bins: [
      { id: 'bits', x: 0.5, y: 2, width: 1, depth: 1.5, height: 5, label: 'Bits', toolhead: 4 },
    ],
  });
}
