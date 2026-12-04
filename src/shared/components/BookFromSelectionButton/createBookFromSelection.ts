import type { Bin, Layout } from '@/core/types';
import { getDesignStorePort } from '@/core/storage/designStorePort';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { bookItemStructure } from '@/shared/items/book/descriptor';
import { createDefaultEnvelope } from '@/shared/items/defaultEnvelope';
import { bookFromSelection } from '@/shared/utils/bookFromSelection';

export function createBookFromSelection(layout: Layout, bins: readonly Bin[], name: string) {
  const plan = bookFromSelection(layout, bins);
  if (!plan) return null;
  const store = getDesignStorePort();
  if (!store) throw new Error('The design store is unavailable');
  return store.saveDesign({
    name,
    kind: 'book',
    structure: bookItemStructure(plan),
    envelope: {
      ...createDefaultEnvelope(DEFAULT_BIN_PARAMS.featureColors),
      width: plan.columns,
      depth: plan.rows,
    },
    thumbnail: null,
    exportFileNameConfig: null,
  });
}
