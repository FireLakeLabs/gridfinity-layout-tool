import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { useState } from 'react';
import type { BookStructure } from '@/shared/types/book';
import { DEFAULT_BOOK_STRUCTURE } from '@/shared/types/book';
import { invalidBookBins } from '@/shared/utils/bookBins';
import { resolveBookPlan } from '@/shared/utils/bookPlan';
import { BookBinsEditor } from './BookBinsEditor';

function Editor() {
  const [book, setBook] = useState<BookStructure>(DEFAULT_BOOK_STRUCTURE);
  return (
    <BookBinsEditor
      plan={resolveBookPlan(book)}
      invalid={invalidBookBins(book)}
      updateBook={(patch) => setBook((previous) => ({ ...previous, ...patch }))}
    />
  );
}

it('creates a matching bin and moves it to an empty pocket', () => {
  render(<Editor />);
  fireEvent.click(screen.getByRole('button', { name: 'Add matching bin' }));
  expect(screen.getByRole('spinbutton', { name: 'Bin height' })).toHaveValue(4);
  const matching = screen.getByRole('button', { name: '1×1×4U' });
  expect(matching).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getByRole('button', { name: 'Cell 2, 3' }));
  expect(screen.getByRole('button', { name: 'Cell 1, 1' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Cell 2, 3' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Remove bin' }));
  expect(screen.queryByRole('combobox', { name: 'Select a bin' })).not.toBeInTheDocument();
});

it('fills the half-cell grid and reports a change that leaves bins without seats', () => {
  render(<Editor />);
  const half = screen.getByRole('checkbox', { name: '21 mm half-cell pockets' });
  fireEvent.click(half);
  fireEvent.click(screen.getByRole('button', { name: 'Fill empty pockets' }));
  expect(screen.getAllByRole('option')).toHaveLength(25);
  fireEvent.click(half);
  expect(screen.getByRole('status')).toHaveTextContent('Some bins no longer fit');
});
