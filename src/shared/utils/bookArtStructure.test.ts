import { expect, it } from 'vitest';
import type { BookArtRegion } from '@/shared/types/bookJacket';
import { rectRing } from './bookArt';
import { bookArtStructure, compareBookArtStructure } from './bookArtStructure';

const box = (xMin: number, yMin: number, xMax: number, yMax: number) =>
  rectRing({ xMin, yMin, xMax, yMax });
const structure = (regions: BookArtRegion[]) =>
  bookArtStructure(regions, 26, 26, (ring) => ring.map(({ x, y }) => ({ x, y })), 1);

it('rejects an opened rim even when almost all the ink remains', () => {
  const original = structure([{ outer: box(2, 2, 24, 24), holes: [box(8, 8, 18, 18)] }]);
  const opened = structure([
    {
      outer: [
        { x: 2, y: 2 },
        { x: 12, y: 2 },
        { x: 12, y: 8 },
        { x: 8, y: 8 },
        { x: 8, y: 18 },
        { x: 18, y: 18 },
        { x: 18, y: 8 },
        { x: 13, y: 8 },
        { x: 13, y: 2 },
        { x: 24, y: 2 },
        { x: 24, y: 24 },
        { x: 2, y: 24 },
      ],
      holes: [],
    },
  ]);
  expect(compareBookArtStructure(original, opened, 0.2)).toBeUndefined();
});

it('names and locates a small enclosed detail that disappears', () => {
  const original = structure([{ outer: box(2, 2, 24, 24), holes: [box(10, 10, 13, 13)] }]);
  const filled = structure([{ outer: box(2, 2, 24, 24), holes: [] }]);
  expect(compareBookArtStructure(original, filled, 0.2)).toEqual([
    { kind: 'hole', shape: 1, hole: 1, xMm: 11.5, yMm: 11.5 },
  ]);
});
