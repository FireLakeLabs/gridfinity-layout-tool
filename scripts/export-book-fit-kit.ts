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
import { build3MFMultiPartBuffer } from '@/features/generation/export/threemfMultiPart';
import { initOcctWasmKernel } from '@/features/generation/worker/generators/__kernel-tests__/kernelInit';
import { exportBookFitKit } from '@/features/generation/worker/generators/book/fitKit';
import type { BookFitKitKind } from '@/features/generation/worker/generators/book/fitKitTypes';
import { loadTestFonts } from '@/test/loadTestFonts';

const KINDS: readonly BookFitKitKind[] = ['mechanical', 'color'];

async function main(): Promise<void> {
  const outDir = resolve(process.argv[2] ?? '.');
  mkdirSync(outDir, { recursive: true });
  await initOcctWasmKernel();
  await loadTestFonts(['jetbrains-mono', 'atkinson', 'atkinson-bold']);
  for (const kind of KINDS) {
    const kit = exportBookFitKit(kind);
    const path = resolve(outDir, `${kit.fileName}.3mf`);
    writeFileSync(
      path,
      build3MFMultiPartBuffer(kit.pieces, {
        name: `Book Fit Kit, ${kind}`,
        firstLayerOrder: kit.firstLayerOrder,
      })
    );
    const triangles = kit.pieces
      .flatMap((piece) => piece.parts)
      .reduce((sum, part) => sum + part.vertices.length / 9, 0);
    process.stdout.write(`${path}: ${kit.pieces.length} pieces, ${triangles} triangles\n`);
  }
}

await main();
