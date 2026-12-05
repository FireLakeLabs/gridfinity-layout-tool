import { describe, expect, it } from 'vitest';
import { DEFAULT_BOOK_STRUCTURE } from '@/shared/types/book';
import { bookFirstLayerEdges } from './bookFirstLayer';
import type { BookPanelDecoration } from '@/shared/types/bookJacket';
import {
  bookBodyName,
  BOOK_PIECE_FILE_SUFFIX,
  BOOK_PIECE_IDS,
  BOOK_PIECE_NAMES,
  bookFileStem,
  listBookBodies,
  listBookPaintBodies,
} from './bookBodies';

describe('book bodies', () => {
  const bodies = listBookBodies(DEFAULT_BOOK_STRUCTURE);

  it('lists each body once, under a name of its own for the slicer', () => {
    const roles = bodies.map((body) => body.role);
    expect(new Set(roles).size).toBe(roles.length);
    const names = roles.map((role) => bookBodyName(role, DEFAULT_BOOK_STRUCTURE));
    expect(new Set(names).size).toBe(names.length);
  });

  it('puts every body in a printed piece, and leaves no piece empty', () => {
    for (const piece of BOOK_PIECE_IDS) {
      expect(bodies.some((body) => body.piece === piece)).toBe(true);
    }
    expect(bodies.every((body) => BOOK_PIECE_IDS.includes(body.piece))).toBe(true);
  });

  it('keeps the bodies that move together in one printed piece', () => {
    const pieceOf = new Map<string, string>();
    for (const body of bodies) {
      expect(pieceOf.get(body.group) ?? body.piece).toBe(body.piece);
      pieceOf.set(body.group, body.piece);
    }
    expect(new Set(pieceOf.values()).size).toBe(BOOK_PIECE_IDS.length);
  });

  it('gives every body a toolhead a slicer can address', () => {
    for (const body of bodies) {
      expect(Number.isInteger(body.toolhead)).toBe(true);
      expect(body.toolhead).toBeGreaterThanOrEqual(1);
    }
  });

  it('names files after the size, and each piece apart', () => {
    expect(bookFileStem({ ...DEFAULT_BOOK_STRUCTURE, columns: 3, rows: 5, heightUnits: 6 })).toBe(
      'book_box_3x5_6u'
    );
    const suffixes = BOOK_PIECE_IDS.map((piece) => BOOK_PIECE_FILE_SUFFIX[piece]);
    expect(new Set(suffixes).size).toBe(suffixes.length);
    for (const suffix of suffixes) expect(suffix).toMatch(/^[a-z_]+$/);
    expect(new Set(BOOK_PIECE_IDS.map((piece) => BOOK_PIECE_NAMES[piece])).size).toBe(
      BOOK_PIECE_IDS.length
    );
  });
});

const panel: BookPanelDecoration = {
  kind: 'panel',
  face: 'frontCover',
  x: 50,
  y: 50,
  turn: 0,
  toolhead: 2,
  outlineToolhead: 3,
  widthMm: 30,
  heightMm: 40,
  radiusMm: 5,
  outlineMm: 3,
};

it.each([1, 2, 3] as const)(
  'filters panel outline on tool %s by touching material',
  (outlineToolhead) => {
    const book = {
      ...DEFAULT_BOOK_STRUCTURE,
      jacket: { ...DEFAULT_BOOK_STRUCTURE.jacket, decorations: [{ ...panel, outlineToolhead }] },
    };
    expect(listBookPaintBodies(book).some(({ role }) => role === 'outline:0')).toBe(true);
    expect(listBookBodies(book).some(({ role }) => role === 'outline:0')).toBe(
      outlineToolhead === 3
    );
    const edges = bookFirstLayerEdges(book, ['lid']);
    if (outlineToolhead === 3) {
      expect(edges.map(({ ink, host }) => [ink, host])).toEqual([
        [3, 2],
        [3, 1],
      ]);
    } else {
      expect(edges.map(({ ink, host }) => [ink, host])).toEqual([[2, 1]]);
    }
  }
);
