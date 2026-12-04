/**
 * Write the Book Fit Kit's two 3MF files without the app.
 *
 *   pnpm exec tsx --tsconfig tsconfig.app.json scripts/export-book-fit-kit.ts <out-dir>
 *
 * Run it from the repo root: the kernel's WASM is read relative to the working
 * directory.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { initOcctWasmKernel } from '@/features/generation/worker/generators/__kernel-tests__/kernelInit';
import {
  BOOK_FIT_KIT_FONTS,
  buildBookFitKitFiles,
} from '@/features/generation/worker/generators/book/fitKitFiles';
import { loadTestFonts } from '@/test/loadTestFonts';

async function main(): Promise<void> {
  const outDir = resolve(process.argv[2] ?? '.');
  mkdirSync(outDir, { recursive: true });
  await initOcctWasmKernel();
  await loadTestFonts(BOOK_FIT_KIT_FONTS);
  for (const [fileName, data] of Object.entries(buildBookFitKitFiles())) {
    const path = resolve(outDir, fileName);
    writeFileSync(path, data);
    process.stdout.write(`${path}: ${data.length} bytes\n`);
  }
}

await main();
