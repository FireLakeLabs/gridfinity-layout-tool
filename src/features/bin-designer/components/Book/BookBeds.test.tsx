import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { bookPlateCentres } from '@/shared/utils/bookMoves';
import { resolveBookPlan } from '@/shared/utils/bookPlan';
import { planBookPlates } from '@/shared/utils/bookPlates';
import type { BookBedSize } from '@/shared/utils/bookPlates';

vi.mock('@/shared/hooks/useThemeEffect', () => ({
  useThreeColors: () => ({ workshopBase: '#101010', lineColor: '#202020', lineOpacity: 0.5 }),
}));

import { BookBeds } from './BookBeds';

// Outside a Canvas the scene elements land in the DOM as plain tags, which is
// enough to read where each bed is put and how it is outlined.
function renderBeds(bed: BookBedSize) {
  const layout = planBookPlates(resolveBookPlan(), bed);
  const { container } = render(<BookBeds layout={layout} bed={bed} />);
  return {
    layout,
    positions: [...container.querySelectorAll('group')].map((group) =>
      (group.getAttribute('position') ?? '').split(',').map(Number)
    ),
    planes: [...container.querySelectorAll('planegeometry')].map((plane) =>
      plane.getAttribute('args')
    ),
    outlines: [...container.querySelectorAll('linebasicmaterial')].map((line) =>
      line.getAttribute('color')
    ),
  };
}

describe('BookBeds', () => {
  it('lays one bed under a book that shares a plate, just below the print', () => {
    const { layout, positions, planes, outlines } = renderBeds({ x: 270, y: 270 });
    expect(layout.plates).toHaveLength(1);
    expect(positions).toHaveLength(1);
    expect(positions[0][0]).toBe(0);
    expect(positions[0][2]).toBeLessThan(0);
    expect(positions[0][2]).toBeGreaterThan(-1);
    expect(planes).toEqual(['270,270']);
    expect(outlines).toEqual(['#202020']);
  });

  it('lays a bed under each plate, where the pieces are moved to', () => {
    const bed = { x: 180, y: 200 };
    const { layout, positions, planes } = renderBeds(bed);
    expect(layout.plates).toHaveLength(2);
    expect(positions.map((position) => position[0])).toEqual(bookPlateCentres(layout, bed));
    expect(planes).toEqual(['180,200', '180,200']);
  });

  it('outlines in red a bed its piece does not fit', () => {
    const { layout, outlines } = renderBeds({ x: 100, y: 100 });
    expect(layout.fits).toBe(false);
    expect(outlines.length).toBeGreaterThan(0);
    expect(new Set(outlines)).toEqual(new Set(['#e5484d']));
  });
});
