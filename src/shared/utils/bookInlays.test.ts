import { beforeAll, expect, it } from 'vitest';
import { getTypeMeasurer } from '@/features/generation/worker/generators/textBuilder';
import { loadTestFonts } from '@/test/loadTestFonts';
import { bookTypeOptions } from './bookInlays';
import { resolveBookPlan } from './bookPlan';

beforeAll(() => loadTestFonts());

it('uses the legacy slot and maps cap height to a fixed font size', () => {
  const plan = resolveBookPlan();
  const measurer = getTypeMeasurer();
  const options = bookTypeOptions(
    plan,
    'title',
    { text: ' Title ', capHeightMm: 8 },
    undefined,
    measurer
  );
  expect(options).toMatchObject({
    face: 'frontCover',
    legacy: plan.textSlots.title,
    options: {
      text: 'Title',
      host: { width: plan.textSlots.title.widthMm, depth: plan.textSlots.title.heightMm },
      style: { sizeMode: 'fixed', fixedSize: 8 / (measurer.vertical('atkinson')?.capHeight ?? 0) },
    },
  });
});

it('swaps the face axes and disables wrapping on rotated text', () => {
  const plan = resolveBookPlan();
  const measurer = getTypeMeasurer();
  const field = { text: 'Spine', capHeightMm: 8 };
  const placement = { face: 'spine', x: 50, y: 50, turn: 90 } as const;
  expect(bookTypeOptions(plan, 'spineText', field, placement, measurer)).toMatchObject({
    turn: 90,
    options: {
      allowWrap: false,
      host: { width: plan.jacket.faces.spine.height, depth: plan.jacket.faces.spine.width },
    },
  });
  expect(
    bookTypeOptions(plan, 'spineText', { ...field, capHeightMm: 1 }, placement, measurer)
  ).toBe('capHeight');
});
