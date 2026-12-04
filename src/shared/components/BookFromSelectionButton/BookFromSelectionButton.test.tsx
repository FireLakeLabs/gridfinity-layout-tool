import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createDefaultLayout } from '@/core/constants';
import { useLabsStore } from '@/core/store/labs';
import { useToastStore } from '@/core/store/toast';
import { registerDesignStorePort, resetDesignStorePort } from '@/core/storage/designStorePort';
import { isOk } from '@/core/result';
import { designStoreAdapter } from '@/features/bin-designer/storage/designStoreAdapter';
import { loadDesign } from '@/features/bin-designer/storage/DesignerStorage';
import { binId, designId, gridUnits, heightUnits } from '@/core/types';
import { createTestBin, resetAllStores } from '@/test/testUtils';
import { BookFromSelectionButton } from './BookFromSelectionButton';

beforeEach(() => {
  resetAllStores();
  useLabsStore.setState(useLabsStore.getInitialState());
  useToastStore.setState({ toasts: [] });
  window.history.replaceState(null, '', '/');
});

it('shows the action only when Book Boxes is enabled and reports an impossible selection', async () => {
  const props = {
    layout: createDefaultLayout(),
    bins: [createTestBin({ height: heightUnits(10) })],
  };
  const { unmount } = render(<BookFromSelectionButton {...props} />);
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
  unmount();
  useLabsStore.getState().toggleFeature('book_box');
  render(<BookFromSelectionButton {...props} />);
  fireEvent.click(screen.getByRole('button', { name: 'Create book box from selection' }));
  await waitFor(() =>
    expect(useToastStore.getState().toasts.at(-1)?.message).toContain(
      'This selection could not fit a book box'
    )
  );
});

afterEach(() => {
  resetDesignStorePort();
  window.history.replaceState(null, '', '/');
});

it('saves the book and opens it from the layout inspector', async () => {
  registerDesignStorePort(designStoreAdapter);
  useLabsStore.getState().toggleFeature('book_box');
  render(
    <BookFromSelectionButton
      layout={createDefaultLayout()}
      bins={[
        createTestBin({ id: binId('screws'), label: 'Screws', width: gridUnits(0.5) }),
        createTestBin({
          id: binId('washers'),
          label: 'Washers',
          width: gridUnits(0.5),
          x: gridUnits(0.5),
        }),
      ]}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'Create book box from selection' }));
  await waitFor(() => expect(window.location.pathname).toBe('/designer'));
  const id = new URLSearchParams(window.location.search).get('id');
  if (!id) throw new Error('Missing saved book ID');
  const saved = await loadDesign(designId(id));
  if (!isOk(saved)) throw new Error(saved.error.code);
  expect(saved.value).toMatchObject({
    kind: 'book',
    structure: {
      columns: 1,
      rows: 1,
      halfPockets: true,
      bins: [{ label: 'Screws' }, { label: 'Washers' }],
    },
  });
});
