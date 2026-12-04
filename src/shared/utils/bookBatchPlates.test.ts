import { describe, expect, it } from 'vitest';
import { bookItemStructure } from '@/shared/items/book/descriptor';
import { bookPrintFootprints, resolveBookPlan } from './bookPlan';
import { planBookBatch } from './bookBatchPlates';
import { turnBookRect } from './bookPlates';

describe('batch book plates', () => {
  it('combines the pieces of multiple small books and reserves clearance at final center', () => {
    const structure = bookItemStructure({ columns: 1, rows: 1, snapLatch: true });
    const batch = [
      { name: 'I', structure },
      { name: 'II', structure },
    ];
    const placed = planBookBatch(batch, true);
    expect(placed).toHaveLength(1);
    const plate = placed?.[0] ?? [];
    expect(plate).toHaveLength(6);
    const bounds = plate.flatMap((placement) => {
      if ('bin' in placement) return [];
      const foot = turnBookRect(
        bookPrintFootprints(resolveBookPlan(structure))[placement.piece],
        placement.quarterTurns
      );
      return [
        {
          left: foot.xMin + placement.x,
          right: foot.xMax + placement.x,
          bottom: foot.yMin + placement.y,
          top: foot.yMax + placement.y,
        },
      ];
    });
    for (const [index, a] of bounds.entries()) {
      expect(a.left).toBeGreaterThanOrEqual(-130);
      expect(a.bottom).toBeGreaterThanOrEqual(-130);
      expect(a.right).toBeLessThanOrEqual(130);
      expect(a.top).toBeLessThanOrEqual(130);
      expect(a.top <= 75 || a.left >= -80).toBe(true);
      for (const b of bounds.slice(index + 1)) {
        expect(
          Math.max(a.left - b.right, b.left - a.right, a.bottom - b.top, b.bottom - a.top)
        ).toBeGreaterThanOrEqual(5.999);
      }
    }
  });

  it('rejects a whole selection if a piece cannot fit', () => {
    expect(
      planBookBatch(
        [{ name: 'Large', structure: bookItemStructure({ rows: 7, columns: 6 }) }],
        false
      )
    ).toBeNull();
  });
});
