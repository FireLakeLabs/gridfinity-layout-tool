import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useBookViewStore } from '@/features/bin-designer/store/bookView';
import type { Projection } from '@/shared/components/preview/CameraRig';
import { DEFAULT_BOOK_VIEW } from '@/shared/utils/bookMoves';
import { BookViewBar } from './BookViewBar';

function renderBar(projection: Projection = 'perspective') {
  const handlers = { onPreset: vi.fn(), onFit: vi.fn(), onProjectionToggle: vi.fn() };
  render(<BookViewBar {...handlers} projection={projection} />);
  return handlers;
}

describe('BookViewBar', () => {
  beforeEach(() => {
    useBookViewStore.setState({ view: DEFAULT_BOOK_VIEW });
  });

  it('offers the four poses and marks the one shown', () => {
    renderBar();
    const group = screen.getByRole('radiogroup', { name: 'Book view' });
    expect(group).toBeInTheDocument();
    expect(screen.getAllByRole('radio').map((radio) => radio.textContent)).toEqual([
      'Closed',
      'Open',
      'Apart',
      'Plates',
    ]);
    expect(screen.getByRole('radio', { name: 'Open' })).toHaveAttribute('aria-checked', 'true');
  });

  it('poses the book from the bar', () => {
    renderBar();
    fireEvent.click(screen.getByRole('radio', { name: 'Plates' }));
    expect(useBookViewStore.getState().view.pose).toBe('plate');
    fireEvent.click(screen.getByRole('radio', { name: 'Closed' }));
    expect(useBookViewStore.getState().view.pose).toBe('closed');
  });

  it('shows the lid angle only where the lid swings', () => {
    renderBar();
    expect(screen.getByRole('slider', { name: 'Lid angle' })).toHaveAttribute(
      'aria-valuetext',
      `${DEFAULT_BOOK_VIEW.openDeg}°`
    );
    fireEvent.click(screen.getByRole('radio', { name: 'Apart' }));
    expect(screen.getByRole('slider', { name: 'Lid angle' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Closed' }));
    expect(screen.queryByRole('slider')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Plates' }));
    expect(screen.queryByRole('slider')).toBeNull();
  });

  it('swings the lid from the slider', () => {
    renderBar();
    fireEvent.change(screen.getByRole('slider', { name: 'Lid angle' }), { target: { value: 45 } });
    expect(useBookViewStore.getState().view).toEqual({ pose: 'open', openDeg: 45 });
    expect(screen.getByText('45°')).toBeInTheDocument();
  });

  it('passes camera presets, fit and the projection toggle up', () => {
    const handlers = renderBar();
    fireEvent.click(screen.getByRole('button', { name: 'Top' }));
    expect(handlers.onPreset).toHaveBeenCalledWith('top');
    fireEvent.click(screen.getByRole('button', { name: 'Fit' }));
    expect(handlers.onFit).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Persp' }));
    expect(handlers.onProjectionToggle).toHaveBeenCalledTimes(1);
  });

  it('names the projection in use', () => {
    renderBar('orthographic');
    expect(screen.getByRole('button', { name: 'Ortho' })).toBeInTheDocument();
  });
});
