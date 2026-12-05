import { readFile } from 'node:fs/promises';
import { copyOnMove } from '@/features/generation/worker/copyOnMove';
import { getTypeMeasurer } from '@/features/generation/worker/generators/textBuilder';
import { loadNodeFonts } from '@/shared/fonts/loadNodeFonts';

let kernel: Promise<void> | undefined;
let fonts = Promise.resolve();
const loadedFonts = new Set<string>();

async function initOcctWasmKernel() {
  const { registerKernel, OcctWasmAdapter } = await import('brepjs');
  const { OcctKernel } = await import('occt-wasm');
  const wasm = await readFile(new URL(import.meta.resolve('occt-wasm/dist/occt-wasm.wasm')));
  const occt = await OcctKernel.init({ wasm });
  registerKernel('occt-wasm', copyOnMove(OcctWasmAdapter.fromKernel(occt)));
}

export async function prepareKernel(families: readonly string[]) {
  await (kernel ??= initOcctWasmKernel());
  fonts = fonts
    .catch(() => undefined)
    .then(async () => {
      const needed = families.filter((font) => !loadedFonts.has(font));
      await loadNodeFonts(needed);
      for (const font of needed) loadedFonts.add(font);
    });
  await fonts;
  return getTypeMeasurer();
}
