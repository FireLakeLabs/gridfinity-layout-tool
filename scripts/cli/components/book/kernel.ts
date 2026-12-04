import { bookInlayFonts } from '@/shared/utils/bookInlays';
import type { BookStructure } from '@/shared/types/book';
import { prepareKernel } from '../../core/kernel';

export function prepareBookKernel(structure: BookStructure) {
  return prepareKernel(bookInlayFonts(structure));
}
