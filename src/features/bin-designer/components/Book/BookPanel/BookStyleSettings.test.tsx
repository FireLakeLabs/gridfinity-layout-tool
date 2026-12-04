import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_BOOK_STRUCTURE } from '@/shared/types/book';
import { BookStyleSettings } from './BookStyleSettings';

describe('BookStyleSettings', () => {
  it('edits the palette and lets any body use any toolhead', () => {
    const updateBook = vi.fn();
    const book = DEFAULT_BOOK_STRUCTURE;
    render(
      <BookStyleSettings
        book={book}
        updateBook={updateBook}
        issues={{}}
        fontFailed={false}
        openEditor={() => {}}
        orderConflict={false}
      />
    );
    fireEvent.change(screen.getByLabelText('T4', { exact: true }), {
      target: { value: '#24ab78' },
    });
    expect(updateBook).toHaveBeenLastCalledWith({ colors: { ...book.colors, 4: '#24ab78' } });
    const backCover = screen.getByRole('combobox', { name: 'Toolhead for Back cover' });
    expect(backCover).toHaveValue('1');
    fireEvent.change(backCover, { target: { value: '4' } });
    expect(updateBook).toHaveBeenLastCalledWith({ toolheads: { ...book.toolheads, backCover: 4 } });
  });

  it('adds a toolhead picker and a warning for a nonempty inlay', () => {
    const book = {
      ...DEFAULT_BOOK_STRUCTURE,
      text: { ...DEFAULT_BOOK_STRUCTURE.text, title: { text: 'Book', capHeightMm: 3 } },
    };
    render(
      <BookStyleSettings
        book={book}
        updateBook={vi.fn()}
        issues={{ title: 'capHeight' }}
        fontFailed={false}
        openEditor={() => {}}
        orderConflict
      />
    );
    expect(screen.getByRole('combobox', { name: 'Toolhead for Title' })).toHaveValue('3');
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveAccessibleDescription(
      'Increase the capital height to print this text.'
    );
    expect(screen.getByText(/some text after its surrounding color/)).toBeInTheDocument();
  });
});
