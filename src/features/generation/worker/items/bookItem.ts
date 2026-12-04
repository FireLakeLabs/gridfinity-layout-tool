/** Book box generator module. */
import { bookInlayFonts } from '@/shared/utils/bookInlays';
import { isItemKind } from '@/shared/types/item';
import { ensureFontsLoaded } from '../wasmInstantiator';
import { exportBook, generateBook } from '../generators/book/bookGenerator';
import type { ItemGeneratorModule } from './generatorRegistry';

export const bookGeneratorModule: ItemGeneratorModule = {
  kind: 'book',
  prepare: async (item) => {
    if (isItemKind(item, 'book')) await ensureFontsLoaded(bookInlayFonts(item.structure));
  },
  generate: (item, onProgress, _isExport, signal) => {
    if (!isItemKind(item, 'book')) {
      throw new Error('book generator received a non-book item');
    }
    return generateBook(item.structure, onProgress, signal);
  },
  export: async (item, format, tolerance, angularTolerance, bookBed) => {
    if (!isItemKind(item, 'book')) {
      throw new Error('book export received a non-book item');
    }
    return exportBook(item.structure, format, tolerance, angularTolerance, bookBed);
  },
};
