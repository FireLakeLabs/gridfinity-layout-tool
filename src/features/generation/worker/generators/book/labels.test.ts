// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { getBounds, withScope } from 'brepjs';
import { loadTestFonts } from '@/test/loadTestFonts';
import { initBrepjs } from '../__kernel-tests__/wasmInit';
import { TEXT_BOOLEAN_EPSILON } from '../textBuilder';
import { buildTextPrism, fontSizeForCapHeight, measureBookText } from './labels';
import type { BookTextPlacement } from './labels';

beforeAll(async () => {
  await initBrepjs();
}, 60000);

describe('book text', () => {
  it('throws while the font is missing, instead of returning nothing', () => {
    const text = { text: 'H', font: 'atkinson', fontSizeMm: 6 } as const;
    expect(() => measureBookText(text)).toThrow(/font is not loaded/);
    expect(() => fontSizeForCapHeight('atkinson', 5)).toThrow(/font is not loaded/);
  });

  describe('with its fonts', () => {
    beforeAll(async () => {
      await loadTestFonts(['atkinson', 'jetbrains-mono']);
    }, 60000);

    it.each([3, 5, 8])('sizes a font so its capitals stand %s mm tall', (capMm) => {
      const fontSizeMm = fontSizeForCapHeight('atkinson', capMm);
      expect(fontSizeMm).toBeGreaterThan(capMm);
      const ink = measureBookText({ text: 'H', font: 'atkinson', fontSizeMm });
      expect(ink.heightMm).toBeCloseTo(capMm, 1);
    });

    it('builds the prism over the asked height, centred on the asked point', () => {
      const placement: BookTextPlacement = {
        text: '0.25',
        font: 'jetbrains-mono',
        fontSizeMm: 5,
        centerX: 20,
        centerY: -7,
        zLo: 1,
        zHi: 3,
      };
      const ink = measureBookText(placement);
      withScope((scope) => {
        const flat = getBounds(buildTextPrism(scope, placement));
        expect(flat.zMin).toBeCloseTo(1, 6);
        expect(flat.zMax).toBeCloseTo(3 + TEXT_BOOLEAN_EPSILON, 6);
        expect((flat.xMin + flat.xMax) / 2).toBeCloseTo(20, 2);
        expect((flat.yMin + flat.yMax) / 2).toBeCloseTo(-7, 2);
        expect(flat.xMax - flat.xMin).toBeCloseTo(ink.widthMm, 2);

        // Turned upright, the text's length runs along Y and its centre stays put.
        const upright = getBounds(buildTextPrism(scope, { ...placement, angleDeg: -90 }));
        expect(upright.yMax - upright.yMin).toBeCloseTo(ink.widthMm, 2);
        expect(upright.xMax - upright.xMin).toBeCloseTo(ink.heightMm, 2);
        expect((upright.xMin + upright.xMax) / 2).toBeCloseTo(20, 2);
        expect((upright.yMin + upright.yMax) / 2).toBeCloseTo(-7, 2);
      });
    });
  });
});
