// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { rectRing } from '@/shared/utils/bookArt';
import { BookArtworkRepairDialog } from './BookArtworkRepairDialog';

it('shows both outlines and the lost detail before accepting an artwork repair', () => {
  const outer = rectRing({ xMin: 0, xMax: 1, yMin: 0, yMax: 1 });
  const hole = rectRing({ xMin: 0.4, xMax: 0.45, yMin: 0.2, yMax: 0.25 });
  const accept = vi.fn();
  const larger = vi.fn();
  const disable = vi.fn();
  render(
    <BookArtworkRepairDialog
      reviewRepair={{
        before: [{ outer, holes: [hole] }],
        after: [{ outer, holes: [] }],
        report: {
          widenedGaps: 0,
          thickenedLines: 1,
          removed: [{ kind: 'hole', shape: 1, hole: 1, xMm: 11, yMm: 5.6 }],
          outlinesBefore: 2,
          outlinesAfter: 1,
        },
        accept,
        larger,
      }}
      summary="One detail removed."
      onClose={vi.fn()}
      onDisable={disable}
    />
  );
  const dialog = within(screen.getByRole('dialog', { name: 'Review artwork repair' }));
  expect(dialog.getByText('Before')).toBeVisible();
  expect(dialog.getByText('After')).toBeVisible();
  expect(dialog.getByText('Hole 1 in shape 1 near (11, 5.6) mm')).toBeVisible();
  expect(accept).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole('button', { name: 'Try a larger size' }));
  fireEvent.click(dialog.getByRole('button', { name: 'Turn off repair' }));
  expect(accept).not.toHaveBeenCalled();
  expect(larger).toHaveBeenCalledOnce();
  expect(disable).toHaveBeenCalledOnce();
  fireEvent.click(dialog.getByRole('button', { name: 'Use anyway' }));
  expect(accept).toHaveBeenCalledOnce();
});
