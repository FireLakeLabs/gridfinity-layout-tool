import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { designId } from '@/core/types';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { bookItemStructure } from '@/shared/items/book/descriptor';
import { createDefaultEnvelope } from '@/shared/items/defaultEnvelope';
import type { SavedBook } from '../../storage/bookSeriesStorage';

const { listShelfBooks, exportBookBatch } = vi.hoisted(() => ({
  listShelfBooks: vi.fn<() => Promise<SavedBook[]>>(),
  exportBookBatch: vi.fn(),
}));
vi.mock('../../storage/bookSeriesStorage', () => ({ listShelfBooks }));
vi.mock('./exportBookBatch', () => ({ exportBookBatch }));

import { Bookshelf } from './Bookshelf';

function book(index: number): SavedBook {
  return {
    id: designId(`book-${index}`),
    name: `Book ${index}`,
    kind: 'book',
    envelope: createDefaultEnvelope(DEFAULT_BIN_PARAMS.featureColors),
    structure: bookItemStructure({}),
    thumbnail: null,
    exportFileNameConfig: null,
    createdAt: '2026-12-03T00:00:00Z',
    updatedAt: '2026-12-03T00:00:00Z',
  };
}

describe('Bookshelf', () => {
  it('browses a long shelf in bounded pages and searches across all pages', async () => {
    listShelfBooks.mockResolvedValueOnce(
      Array.from({ length: 140 }, (_, index) => book(index + 1))
    );
    render(<Bookshelf />);
    expect(await screen.findByRole('button', { name: 'Book 1' })).toBeInTheDocument();
    expect(screen.getAllByRole('checkbox')).toHaveLength(48);
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('button', { name: 'Book 49' })).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Search books' }), {
      target: { value: 'Book 140' },
    });
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Book 140' })).toBeInTheDocument();
  });

  it('exports a cross-series selection and cancels its export', async () => {
    const root = { ...book(1), seriesName: 'Workshop' };
    const volume = { ...book(2), variantOf: root.id };
    listShelfBooks.mockResolvedValueOnce([root, volume, book(3)]);
    exportBookBatch.mockImplementation(
      (_books, _format, signal: AbortSignal, progress: (done: number, total: number) => void) =>
        new Promise((resolve) => {
          signal.addEventListener('abort', () => resolve('done'), { once: true });
          progress(1, 2);
        })
    );
    render(<Bookshelf />);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select Book 2' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Book 3' }));
    fireEvent.click(screen.getByRole('button', { name: 'Export selection as STEP' }));
    expect(await screen.findByRole('status')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('1 / 2'));
    expect(exportBookBatch.mock.calls[0][0]).toEqual(
      [volume, book(3)].map(({ name, structure }) => ({ name, structure }))
    );
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
    expect(exportBookBatch.mock.calls[0][2].aborted).toBe(true);
  });
});
