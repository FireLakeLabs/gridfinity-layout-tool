// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { DEFAULT_BOOK_STRUCTURE } from '@/shared/types/book';
import { resolveBookPlan } from '@/shared/utils/bookPlan';
import { BookJacketEditor } from './BookJacketEditor';

it('applies a template as a single update and retains the book title', () => {
  const plan = resolveBookPlan({
    text: { ...DEFAULT_BOOK_STRUCTURE.text, title: { text: 'Atlas', capHeightMm: 8 } },
  });
  const updateBook = vi.fn();
  render(
    <BookJacketEditor
      plan={plan}
      updateBook={updateBook}
      onClose={() => {}}
      measurer={null}
      lettering={{ inlays: [], issues: {} }}
    />
  );
  const dialog = within(screen.getByRole('dialog', { name: 'Edit jacket' }));
  fireEvent.click(dialog.getByRole('button', { name: 'Apply classic jacket' }));
  expect(updateBook).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      jacket: expect.objectContaining({ bands: 4, pageTexture: true }),
      text: expect.objectContaining({
        title: expect.objectContaining({ text: 'Atlas', font: 'source-serif' }),
      }),
    })
  );
});
