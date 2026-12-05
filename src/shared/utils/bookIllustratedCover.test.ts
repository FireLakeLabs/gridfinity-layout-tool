import { beforeAll, expect, it } from 'vitest';
import { loadTestFonts } from '@/test/loadTestFonts';
import { getTypeMeasurer } from '@/features/generation/worker/generators/textBuilder';
import { illustratedBookCover, illustratedBookFitsSize } from './bookIllustratedCover';
import { resolveBookPlan } from './bookPlan';
import { planBookInlays } from './bookInlays';

beforeAll(() => loadTestFonts(['lilita-one']));

it('reserves outlined artwork and puts the spine header near the head', () => {
  const plan = resolveBookPlan({ columns: 2, rows: 3 });
  const measure = getTypeMeasurer();
  expect(illustratedBookFitsSize(plan.structure)).toBe(true);
  const style = illustratedBookCover(plan, measure, {
    coverColor: '#123456',
    title: 'Atlas',
    subtitle: 'Field Kit',
    regions: [
      {
        outer: [
          { x: 0.5, y: 0 },
          { x: 1, y: 0.5 },
          { x: 0.5, y: 1 },
          { x: 0, y: 0.5 },
        ],
        holes: [],
      },
    ],
  });
  expect(style.jacket.decorations[0]).toMatchObject({ kind: 'panel', outlineMm: 3.2 });
  expect(style.jacket.decorations[3]).toMatchObject({ face: 'spine', x: 50, turn: 90 });
  expect(style.text.spineText.placement).toMatchObject({ x: 50, turn: 90 });
  expect(style.text.spineText.placement?.y).toBeGreaterThan(style.jacket.decorations[3].y);
  expect(style.toolheads).toMatchObject({ pageBlock: 2, lidPanel: 2 });
  const { issues } = planBookInlays(resolveBookPlan({ ...plan.structure, ...style }), measure);
  expect(issues).toEqual({});
});

it('exposes the preset footprint cutoff before it can replace a jacket', () => {
  expect(illustratedBookFitsSize(resolveBookPlan({ columns: 1, rows: 4 }).structure)).toBe(false);
  expect(illustratedBookFitsSize(resolveBookPlan({ columns: 3, rows: 2 }).structure)).toBe(false);
});
