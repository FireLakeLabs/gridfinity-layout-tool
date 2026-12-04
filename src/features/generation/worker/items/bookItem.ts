/** Book box generator module. */
import { BOOK_TEXT_ROLES } from '@/shared/types/book';
import { BOOK_INLAY_FONT } from '@/shared/utils/bookInlays';
import { isItemKind } from '@/shared/types/item';
import { ensureFontsLoaded } from '../wasmInstantiator';
import { exportBook, generateBook } from '../generators/book/bookGenerator';
import type { ItemGeneratorModule } from './generatorRegistry';

export const bookGeneratorModule: ItemGeneratorModule = {
  kind: 'book',
  prepare: async (item) => {
    if (
      isItemKind(item, 'book') &&
      BOOK_TEXT_ROLES.some((role) => item.structure.text[role].text.trim())
    ) {
      await ensureFontsLoaded([BOOK_INLAY_FONT]);
    }
  },
  generate: (item, onProgress, _isExport, signal) => {
    if (!isItemKind(item, 'book')) {
      throw new Error('book generator received a non-book item');
    }
    return generateBook(item.structure, onProgress, signal);
  },
  export: async (item, format, tolerance, angularTolerance) => {
    if (!isItemKind(item, 'book')) {
      throw new Error('book export received a non-book item');
    }
    return exportBook(item.structure, format, tolerance, angularTolerance);
  },
};
