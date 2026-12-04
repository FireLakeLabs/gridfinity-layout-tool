import { render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { planFilledBookPlates } from '@/shared/utils/bookBinPlates';
import { BOOK_U1_BED } from '@/shared/utils/bookBinParams';
import { resolveBookPlan } from '@/shared/utils/bookPlan';
import type { BookBodyInstance } from '../BookBodyMesh';
import { BookBinMeshes } from './BookBinMeshes';

const worker = vi.hoisted(() => ({
  init: vi.fn().mockResolvedValue(undefined),
  destroy: vi.fn(),
  generateImmediate: vi.fn().mockResolvedValue({ mesh: {} }),
}));

vi.mock('@/shared/generation/bridge', () => ({
  GenerationBridge: class {
    init = worker.init;
    destroy = worker.destroy;
    generateImmediate = worker.generateImmediate;
  },
  getActiveKernel: () => 'occt-wasm',
}));

vi.mock('@react-three/fiber', () => ({ useThree: () => vi.fn() }));
vi.mock('../BookBodyMesh', () => ({
  BookBodyMesh: ({ instances }: { instances: readonly BookBodyInstance[] }) => (
    <div data-testid="book-bin-mesh">
      {instances.map(({ id, position }) => (
        <span key={id} data-position={position.join(',')} />
      ))}
    </div>
  ),
}));

it('generates repeated bins once and draws each on the pocket floor', async () => {
  const first = {
    id: 'one',
    x: 0,
    y: 0,
    width: 1,
    depth: 1,
    height: 4,
    label: '',
    toolhead: 3,
  } as const;
  const plan = resolveBookPlan({ bins: [first, { ...first, id: 'two', x: 1 }] });
  const filled = planFilledBookPlates(plan, BOOK_U1_BED);
  const { container, rerender } = render(
    <BookBinMeshes plan={plan} filled={filled} bed={BOOK_U1_BED} view="open" />
  );
  await waitFor(() => expect(screen.getAllByTestId('book-bin-mesh')).toHaveLength(1));
  expect(worker.generateImmediate).toHaveBeenCalledTimes(1);
  const poses = [...container.querySelectorAll('[data-position]')].map((group) =>
    group.getAttribute('data-position')
  );
  expect(poses).toEqual([`-21,-42,${plan.z.pocketFloor}`, `21,-42,${plan.z.pocketFloor}`]);
  rerender(<BookBinMeshes plan={plan} filled={filled} bed={BOOK_U1_BED} view="closed" />);
  expect(screen.queryByTestId('book-bin-mesh')).not.toBeInTheDocument();
});
