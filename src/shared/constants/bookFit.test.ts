import { describe, expect, it } from 'vitest';
import {
  BOOK_FIT_MAGNET_BORE_LADDER_MM,
  BOOK_FIT_PIN_BORE_LADDER_MM,
  BOOK_HINGE_AXIS_Z_MM,
  BOOK_HINGE_BED_FLAT_MM,
  BOOK_HINGE_KNUCKLE_RADIUS_MM,
  BOOK_HINGE_LEAF_EDGE_MM,
  BOOK_HINGE_PIN_DIAMETER_MM,
  BOOK_HINGE_PIN_SEAT_END_DIAMETER_MM,
  BOOK_MAGNET_SIZES,
  DEFAULT_BOOK_FIT_PROFILE,
  bookInlayDepthMm,
} from './bookFit';

describe('book fit constants', () => {
  it('makes an inlay three layers deep on the given layer heights', () => {
    expect(bookInlayDepthMm()).toBeCloseTo(0.65, 9);
    expect(bookInlayDepthMm(0.2, 0.2)).toBeCloseTo(0.6, 9);
    expect(bookInlayDepthMm(0.3, 0.1, 2)).toBeCloseTo(0.4, 9);
  });

  it('defaults to the 4 × 3 mm magnet', () => {
    expect(BOOK_MAGNET_SIZES[0]).toEqual({ id: '4x3', diameterMm: 4, heightMm: 3 });
    expect(new Set(BOOK_MAGNET_SIZES.map((m) => m.id)).size).toBe(BOOK_MAGNET_SIZES.length);
  });

  it('keeps every ladder in rising order, so the loosest fit prints last', () => {
    for (const ladder of [BOOK_FIT_PIN_BORE_LADDER_MM, BOOK_FIT_MAGNET_BORE_LADDER_MM]) {
      expect([...ladder].sort((a, b) => a - b)).toEqual([...ladder]);
      expect(new Set(ladder).size).toBe(ladder.length);
    }
    expect(BOOK_FIT_MAGNET_BORE_LADDER_MM).toContain(0);
  });

  it('prints every default clearance as one step of its ladder', () => {
    expect(BOOK_FIT_PIN_BORE_LADDER_MM).toContain(DEFAULT_BOOK_FIT_PROFILE.pinBoreExtraMm);
    expect(BOOK_FIT_MAGNET_BORE_LADDER_MM).toContain(DEFAULT_BOOK_FIT_PROFILE.magnetBoreExtraMm);
  });

  it('seats the knuckle on a bed flat and leaves a wall round every bore on the ladder', () => {
    expect(BOOK_HINGE_AXIS_Z_MM).toBe(BOOK_HINGE_KNUCKLE_RADIUS_MM - BOOK_HINGE_BED_FLAT_MM);
    expect(BOOK_HINGE_LEAF_EDGE_MM).toBeGreaterThan(BOOK_HINGE_KNUCKLE_RADIUS_MM);
    const widest = BOOK_HINGE_PIN_DIAMETER_MM + Math.max(...BOOK_FIT_PIN_BORE_LADDER_MM);
    expect(BOOK_HINGE_AXIS_Z_MM - widest / 2).toBeGreaterThan(1);
  });

  it('narrows the seat to less than the pin, so the pin always wedges', () => {
    expect(BOOK_HINGE_PIN_SEAT_END_DIAMETER_MM).toBeLessThan(BOOK_HINGE_PIN_DIAMETER_MM - 0.3);
    expect(Math.min(...BOOK_FIT_PIN_BORE_LADDER_MM)).toBeGreaterThan(0);
  });
});
