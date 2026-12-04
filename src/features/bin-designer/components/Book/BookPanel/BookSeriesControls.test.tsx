import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { useDesignerStore } from '../../../store';
import { BookSeriesControls } from './BookSeriesControls';

it('sets the volume number independently of the jacket wording', () => {
  useDesignerStore.getState().newDesign('book');
  const book = useDesignerStore.getState().structure;
  if (book?.kind !== 'book') throw new Error('Book missing');
  render(<BookSeriesControls book={book} current={undefined} />);
  fireEvent.change(screen.getByRole('textbox', { name: 'Volume number' }), {
    target: { value: 'IV' },
  });
  expect(useDesignerStore.getState().structure).toMatchObject({
    volume: 'IV',
    text: { title: { text: '' }, spineText: { text: '' } },
  });
});
