// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import type { BookStructure } from '@/shared/types/book';
import {
  BOOK_COLUMNS_RANGE,
  BOOK_HEIGHT_UNITS_RANGE,
  BOOK_ROWS_RANGE,
  DEFAULT_BOOK_STRUCTURE,
} from '@/shared/types/book';
import { listBookBodies } from '@/shared/utils/bookBodies';
import { splitBookMesh } from '@/shared/utils/bookMesh';
import { resolveBookPlan } from '@/shared/utils/bookPlan';
import { buildBookProxyMesh } from '@/shared/utils/bookProxy';
import { bookPartsMatch } from '@/shared/utils/bookView';
import { initBrepjs } from '../__kernel-tests__/wasmInit';
import { meshBookBox } from './bookBox';

beforeAll(async () => {
  await initBrepjs();
}, 60000);

/**
 * The preview draws the worker's mesh, and the 3MF export is written, only
 * once that mesh passes for the boxes drawn in its place. A body the kernel
 * builds further from its box than the tolerance would leave the preview on
 * boxes and the export waiting, with nothing reporting a failure.
 */
describe('book box and its stand-in boxes', () => {
  const sizes: ReadonlyArray<[string, Partial<BookStructure>]> = [
    ['the default', DEFAULT_BOOK_STRUCTURE],
    ['a latched book without closure magnets', { snapLatch: true, closureMagnets: false }],
    [
      'the smallest',
      {
        columns: BOOK_COLUMNS_RANGE.min,
        rows: BOOK_ROWS_RANGE.min,
        heightUnits: BOOK_HEIGHT_UNITS_RANGE.min,
        magnetId: '4x3',
      },
    ],
    ['a wide, low one with 6 mm magnets', { columns: 5, rows: 2, heightUnits: 3, magnetId: '6x2' }],
    ['a narrow, tall one', { columns: 1, rows: 4, heightUnits: 9, magnetId: '6x3' }],
    [
      'the largest',
      {
        columns: BOOK_COLUMNS_RANGE.max,
        rows: BOOK_ROWS_RANGE.max,
        heightUnits: BOOK_HEIGHT_UNITS_RANGE.max,
        magnetId: '6x3',
      },
    ],
  ];

  it.each(sizes)(
    'builds %s within reach of the boxes that stand in for it',
    (_label, structure) => {
      const plan = resolveBookPlan(structure);
      const bodyCount = listBookBodies(plan.structure).length;
      const exact = splitBookMesh(meshBookBox(plan), bodyCount);
      const proxy = splitBookMesh(buildBookProxyMesh(plan), bodyCount);
      expect(exact).toHaveLength(bodyCount);
      expect(proxy).toHaveLength(bodyCount);
      if (!exact || !proxy) return;
      exact.forEach((part, index) => {
        expect(
          bookPartsMatch([part], [proxy[index]]),
          listBookBodies(plan.structure)[index].role
        ).toBe(true);
      });
    },
    240000
  );
});
