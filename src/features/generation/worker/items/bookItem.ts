/** Book box generator module. */
import { isItemKind } from '@/shared/types/item';
import { exportBook, generateBook } from '../generators/book/bookGenerator';
import type { ItemGeneratorModule } from './generatorRegistry';

export const bookGeneratorModule: ItemGeneratorModule = {
  kind: 'book',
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
