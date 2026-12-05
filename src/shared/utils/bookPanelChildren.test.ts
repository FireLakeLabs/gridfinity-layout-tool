import { expect, it } from 'vitest';
import type { BookPanelDecoration } from '@/shared/types/bookJacket';
import { planBookInlays } from './bookInlays';
import { moveBookPanel } from './bookPanelChildren';
import { resolveBookPlan } from './bookPlan';

const position = { face: 'frontCover', x: 50, y: 50, turn: 0 } as const;
const panel = {
  ...position,
  kind: 'panel',
  toolhead: 2,
  outlineToolhead: 3,
  widthMm: 72,
  heightMm: 82,
  radiusMm: 8,
  outlineMm: 3,
} satisfies BookPanelDecoration;

function fixture(toolhead: 2 | 4, x = 48) {
  return resolveBookPlan({
    columns: 3,
    rows: 4,
    jacket: {
      bands: null,
      pageTexture: false,
      decorations: [
        panel,
        {
          ...position,
          x,
          y: 54,
          toolhead,
          kind: 'art',
          sizeMm: 24,
          regions: [
            {
              outer: [
                { x: 0, y: 0 },
                { x: 1, y: 0 },
                { x: 1, y: 1 },
                { x: 0, y: 1 },
              ],
              holes: [],
            },
          ],
        },
      ],
    },
  });
}

it('moves and scales artwork in one update, keeping it hosted', () => {
  const plan = fixture(4);
  const initial = planBookInlays(plan, null);
  const patch = moveBookPanel(plan, initial.inlays, 0, panel, {
    ...panel,
    x: 61,
    y: 65,
    widthMm: 50,
    heightMm: 59,
  });
  const updated = planBookInlays(resolveBookPlan({ ...plan.structure, ...patch }), null);
  expect(updated.issues).toEqual({});
  expect(updated.inlays.find(({ role }) => role === 'jacket:1')).toMatchObject({
    panelHost: 'jacket:0',
  });
  expect(patch.jacket.decorations[1]).toMatchObject({ sizeMm: expect.closeTo(16) });
});

it('keeps invalid same-tool artwork associated with its panel for the preview', () => {
  const { inlays, issues } = planBookInlays(fixture(2), null);
  expect(issues['jacket:1']).toBe('panelToolhead');
  expect(inlays.find(({ role }) => role === 'jacket:1')?.panelHost).toBe('jacket:0');
});

it('rejects artwork crossing the rim', () => {
  const { issues } = planBookInlays(fixture(4, 84), null);
  expect(issues).toMatchObject({ 'jacket:0': 'overlap', 'jacket:1': 'overlap' });
});
