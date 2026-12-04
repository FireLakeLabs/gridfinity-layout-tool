import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useLayoutStore } from '@/core/store/layout';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useBookViewStore } from '@/features/bin-designer/store/bookView';
import { BOOK_COLUMNS_RANGE } from '@/shared/types/book';
import type { BookItemStructure } from '@/shared/types/book';
import { DEFAULT_BOOK_VIEW } from '@/shared/utils/bookMoves';
import { resolveBookPlan } from '@/shared/utils/bookPlan';
import { resetAllStores } from '@/test/testUtils';
import type { BookExportFormat } from './useBookExport';

const exportBookMock = vi.fn();
let exporting: BookExportFormat | null = null;
vi.mock('./useBookExport', () => ({
  useBookExport: () => ({ exporting, exportBook: exportBookMock }),
}));

import { BookPanel } from './BookPanel';

function book(): BookItemStructure {
  const { structure } = useDesignerStore.getState();
  if (structure?.kind !== 'book') throw new Error('The designer does not hold a book');
  return structure;
}

describe('BookPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    exporting = null;
    resetAllStores();
    useLayoutStore.getState().setPrintBedSize(270, 270);
    useDesignerStore.setState(useDesignerStore.getInitialState());
    useBookViewStore.setState({ view: DEFAULT_BOOK_VIEW });
    useDesignerStore.getState().newDesign('book');
  });

  it('renders nothing for a bin', () => {
    useDesignerStore.getState().newDesign('bin');
    const { container } = render(<BookPanel />);
    expect(container.querySelector('[data-testid="book-panel"]')).toBeNull();
  });

  it('says what the book holds and how big it is closed', () => {
    render(<BookPanel />);
    const { x, y, z } = resolveBookPlan(book()).closedSizeMm;
    expect(screen.getByText('Holds a 2 × 3 grid of bins up to 4U tall.')).toBeInTheDocument();
    expect(
      screen.getByText(`Closed: ${x.toFixed(1)} × ${y.toFixed(1)} × ${z.toFixed(1)} mm`)
    ).toBeInTheDocument();
  });

  it('steps each size, and the footprint follows', () => {
    render(<BookPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Increase Columns' }));
    fireEvent.click(screen.getByRole('button', { name: 'Decrease Rows' }));
    fireEvent.click(screen.getByRole('button', { name: 'Increase Bin height' }));
    expect(book()).toMatchObject({ columns: 3, rows: 2, heightUnits: 5 });
    expect(useDesignerStore.getState().envelope).toMatchObject({ width: 3, depth: 2 });
    expect(screen.getByText('Holds a 3 × 2 grid of bins up to 5U tall.')).toBeInTheDocument();
  });

  it('stops at the largest book', () => {
    useDesignerStore.getState().updateBook({ columns: BOOK_COLUMNS_RANGE.max });
    render(<BookPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Increase Columns' }));
    expect(book().columns).toBe(BOOK_COLUMNS_RANGE.max);
  });

  it('changes the closure magnet and counts how many to buy', () => {
    render(<BookPanel />);
    expect(screen.getByRole('radio', { name: '4 × 3 mm' })).toHaveAttribute('aria-checked', 'true');
    const needed = 2 * resolveBookPlan(book()).magnets.centers.length;
    expect(screen.getByText(`Magnets needed: ${needed}`)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: '6 × 2 mm' }));
    expect(book().magnetId).toBe('6x2');
  });

  it('says how the pieces plate on the bed in use', () => {
    const { rerender } = render(<BookPanel />);
    expect(screen.getByText('All three pieces fit on one plate.')).toBeInTheDocument();

    useLayoutStore.getState().setPrintBedSize(180, 180);
    rerender(<BookPanel />);
    expect(screen.getByText('The three pieces need 2 plates.')).toBeInTheDocument();

    useLayoutStore.getState().setPrintBedSize(100, 100);
    rerender(<BookPanel />);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'A piece is larger than the 100 × 100 mm print bed.'
    );
  });

  it('lays the book out on its plates and back', () => {
    render(<BookPanel />);
    const show = screen.getByRole('button', { name: 'Show plates' });
    expect(show).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(show);
    expect(useBookViewStore.getState().view.pose).toBe('plate');
    const hide = screen.getByRole('button', { name: 'Hide plates' });
    expect(hide).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(hide);
    expect(useBookViewStore.getState().view.pose).toBe('open');
  });

  it('exports each format', () => {
    render(<BookPanel />);
    for (const [name, format] of [
      ['3MF', '3mf'],
      ['STL', 'stl'],
      ['STEP', 'step'],
    ] as const) {
      fireEvent.click(screen.getByRole('button', { name }));
      expect(exportBookMock).toHaveBeenLastCalledWith(format);
    }
    expect(
      screen.getByText('3MF opens in a slicer with the pieces laid out and named.')
    ).toBeInTheDocument();
  });

  it('holds the other exports back while one is written, and says why a 3MF waits', () => {
    exporting = '3mf';
    render(<BookPanel />);
    for (const name of ['3MF', 'STL', 'STEP']) {
      expect(screen.getByRole('button', { name })).toBeDisabled();
    }
    expect(
      screen.getByText('Waiting for the exact shape before writing the file…')
    ).toBeInTheDocument();
  });

  it('changes fit settings, resets them and downloads the calibration kit', () => {
    render(<BookPanel />);
    const before = book().fit.pinBoreExtraMm;
    fireEvent.click(screen.getByRole('button', { name: 'Increase Extra pin bore diameter' }));
    expect(book().fit.pinBoreExtraMm).toBeCloseTo(before + 0.05);
    expect(resolveBookPlan(book()).hinge.boreDiameterMm).toBeCloseTo(1.75 + before + 0.05);
    fireEvent.click(screen.getByRole('button', { name: 'Reset fit settings' }));
    expect(book().fit.pinBoreExtraMm).toBe(before);
    fireEvent.click(screen.getByRole('button', { name: 'Download Book Fit Kit' }));
    expect(exportBookMock).toHaveBeenLastCalledWith('fitKit');
  });

  it('says how much filament each hinge pin takes', () => {
    render(<BookPanel />);
    const length = Math.ceil(resolveBookPlan(book()).hinge.pinLengthMm);
    expect(
      screen.getByText(`Each of the two pins takes about ${length} mm.`, { exact: false })
    ).toBeInTheDocument();
  });

  it('goes back to a new bin', () => {
    render(<BookPanel />);
    fireEvent.click(screen.getByRole('button', { name: '← New bin' }));
    expect(useDesignerStore.getState().itemKind).toBe('bin');
  });
});
