import { initOcctWasmKernel } from '@/features/generation/worker/generators/__kernel-tests__/kernelInit';
import { getTypeMeasurer } from '@/features/generation/worker/generators/textBuilder';
import { loadTestFonts } from '@/test/loadTestFonts';
import { bookInlayFonts } from '@/shared/utils/bookInlays';
import type { BookStructure } from '@/shared/types/book';

let kernel: Promise<void> | undefined;
let fonts = Promise.resolve();
const loadedFonts = new Set<string>();

export async function prepareBookKernel(structure: BookStructure) {
  await (kernel ??= initOcctWasmKernel());
  fonts = fonts
    .catch(() => undefined)
    .then(async () => {
      const needed = bookInlayFonts(structure).filter((font) => !loadedFonts.has(font));
      await loadTestFonts(needed);
      for (const font of needed) loadedFonts.add(font);
    });
  await fonts;
  return getTypeMeasurer();
}
