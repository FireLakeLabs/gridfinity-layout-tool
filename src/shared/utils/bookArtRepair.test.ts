import { expect, it } from 'vitest';
import { printableBookArt } from './bookArtRepair';
import { bookArtIssue, rectRing } from './bookArt';

it('preserves an already printable 0.7 mm opening', () => {
  const art = [
    {
      outer: rectRing({ xMin: 0, yMin: 0, xMax: 1, yMax: 1 }),
      holes: [rectRing({ xMin: 0.4, yMin: 0.4, xMax: 0.435, yMax: 0.7 })],
    },
  ];
  expect(printableBookArt(art, 20)).toMatchObject({
    regions: art,
    changedPercent: 0,
    repairReport: { outlinesBefore: 2, outlinesAfter: 2 },
  });
});

it('widens a thin slot without closing it and allows the original to be checked', () => {
  const art = [
    {
      outer: rectRing({ xMin: 0, yMin: 0, xMax: 1, yMax: 1 }),
      holes: [rectRing({ xMin: 0.48, yMin: 0.3, xMax: 0.5, yMax: 0.7 })],
    },
  ];
  expect(printableBookArt(art, 20, false)).toEqual({ issue: 'stroke' });
  const fixed = printableBookArt(art, 20);
  if (!fixed.regions) throw new Error('Expected repaired artwork');
  expect(fixed.regions[0].holes).toHaveLength(1);
  expect(fixed.repairReport).toMatchObject({
    widenedGaps: expect.any(Number),
    removed: [],
    outlinesBefore: 2,
    outlinesAfter: 2,
  });
  expect(fixed.repairReport.widenedGaps).toBeGreaterThan(0);
  expect(fixed.changedPercent).toBeGreaterThan(0);
  expect(fixed.changedPercent).toBeLessThanOrEqual(15);
  expect(
    bookArtIssue(
      fixed.regions.map(({ outer, holes }) => ({
        outer: outer.map(({ x, y }) => ({ x: x * 20, y: y * 20 })),
        holes: holes.map((hole) => hole.map(({ x, y }) => ({ x: x * 20, y: y * 20 }))),
      }))
    )
  ).toBeUndefined();
});

it('reports changes to both colours in a printable candidate that needs acceptance', () => {
  const holes = Array.from({ length: 12 }, (_, i) =>
    rectRing({ xMin: 0.3 + i * 0.031, xMax: 0.314 + i * 0.031, yMin: 0.35, yMax: 0.65 })
  );
  const art = [{ outer: rectRing({ xMin: 0, xMax: 1, yMin: 0, yMax: 1 }), holes }];
  const result = printableBookArt(art, 12);
  expect(result.issue).toBe('fidelity');
  const report = 'candidate' in result ? result.candidate?.repairReport : undefined;
  expect(report?.widenedGaps).toBeGreaterThan(0);
  expect(report?.thickenedLines).toBeGreaterThan(0);
  expect(report?.outlinesAfter).toBeLessThan(13);
});
