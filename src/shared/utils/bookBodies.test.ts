import { describe, expect, it } from 'vitest';
import { DEFAULT_BOOK_STRUCTURE } from '@/shared/types/book';
import {
  BOOK_BODY_NAMES,
  BOOK_PIECE_FILE_SUFFIX,
  BOOK_PIECE_IDS,
  BOOK_PIECE_NAMES,
  bookFileStem,
  listBookBodies,
} from './bookBodies';

describe('book bodies', () => {
  const bodies = listBookBodies(DEFAULT_BOOK_STRUCTURE);

  it('lists each body once, under a name of its own for the slicer', () => {
    const roles = bodies.map((body) => body.role);
    expect(new Set(roles).size).toBe(roles.length);
    const names = roles.map((role) => BOOK_BODY_NAMES[role]);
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
    // The lid and the spine print as one piece joined by the hinge, and still swing apart.
    expect(pieceOf.get('lid')).toBe(pieceOf.get('spine'));
    expect(pieceOf.get('base')).not.toBe(pieceOf.get('lid'));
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
