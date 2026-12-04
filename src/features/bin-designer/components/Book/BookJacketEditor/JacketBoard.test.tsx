// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { resolveBookPlan } from '@/shared/utils/bookPlan';
import { JacketBoard } from './JacketBoard';

it('shows all three printable faces and switches the active face', () => {
  const onFace = vi.fn();
  render(
    <JacketBoard
      plan={resolveBookPlan()}
      inks={[]}
      issues={{}}
      measurer={null}
      selected={null}
      activeFace="frontCover"
      onFace={onFace}
      onSelect={() => {}}
      onMove={() => {}}
    />
  );
  expect(screen.getByRole('img', { name: 'Unfolded book jacket' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Front cover' })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  fireEvent.click(screen.getByRole('button', { name: 'Back cover' }));
  expect(onFace).toHaveBeenCalledWith('backCover');
});
