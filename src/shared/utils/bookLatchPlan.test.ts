import { describe, expect, it } from 'vitest';
import { BOOK_FIT_LATCH_LADDER_MM, DEFAULT_BOOK_FIT_PROFILE } from '@/shared/constants/bookFit';
import { resolveBookPlan } from './bookPlan';

describe('PLA latch mechanics', () => {
  it.each(BOOK_FIT_LATCH_LADDER_MM)(
    'keeps %.2f mm clearance within the flexure budget',
    (clearance) => {
      const { latch } = resolveBookPlan({
        snapLatch: true,
        fit: { ...DEFAULT_BOOK_FIT_PROFILE, latchClearanceMm: clearance },
      });
      if (!latch) throw new Error('Expected latch');
      const { lengthMm: length, thicknessMm: thickness, deflectionMm: travel } = latch;
      const width = latch.spring.halfWidth * 2;
      // Cantilever with a conservative strain allowance at the tapered root.
      const strain = (1.2 * (3 * thickness * travel)) / (2 * length ** 2);
      const inertia = (width * thickness ** 3) / 12;
      const forceAt = (modulus: number) => (3 * modulus * inertia * travel) / length ** 3;
      // A 45° ramp with Coulomb friction of 0.3 multiplies the lateral load.
      const rampFactor = (1 + 0.3) / (1 - 0.3);
      expect(latch.rootRadiusMm).toBeGreaterThan(thickness);
      expect(latch.engagementMm).toBeGreaterThan(0.25);
      expect(thickness).toBeGreaterThanOrEqual(3 * 0.42);
      expect(strain).toBeLessThanOrEqual(0.005);
      expect(forceAt(2000) * rampFactor).toBeGreaterThan(2);
      expect(forceAt(3500) * rampFactor).toBeLessThan(8);
    }
  );
});
