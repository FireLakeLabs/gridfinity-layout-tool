/**
 * Write a book box's print plate as a 3MF without the app.
 *
 *   pnpm exec tsx --tsconfig tsconfig.app.json scripts/export-book-box.ts <out-dir> [columns rows heightUnits [magnetId]]
 *
 * Run it from the repo root: the kernel's WASM is read relative to the working
 * directory.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { build3MFMultiPartBuffer } from '@/features/generation/export/threemfMultiPart';
import { initOcctWasmKernel } from '@/features/generation/worker/generators/__kernel-tests__/kernelInit';
import { exportBookBox } from '@/features/generation/worker/generators/book/bookBox';
import { resolveBookPlan } from '@/shared/utils/bookPlan';

async function main(): Promise<void> {
  const args: readonly (string | undefined)[] = process.argv.slice(2);
  const [dir, columns, rows, heightUnits, magnetId] = args;
  const outDir = resolve(dir ?? '.');
  mkdirSync(outDir, { recursive: true });
  await initOcctWasmKernel();
  const plan = resolveBookPlan({
    ...(columns !== undefined ? { columns: Number(columns) } : {}),
    ...(rows !== undefined ? { rows: Number(rows) } : {}),
    ...(heightUnits !== undefined ? { heightUnits: Number(heightUnits) } : {}),
    ...(magnetId !== undefined ? { magnetId } : {}),
  });
  const book = exportBookBox(plan);
  const path = resolve(outDir, `${book.fileName}.3mf`);
  writeFileSync(path, build3MFMultiPartBuffer(book.pieces, { name: 'Book box' }));
  const { x, y, z } = plan.closedSizeMm;
  const triangles = book.pieces
    .flatMap((piece) => piece.parts)
    .reduce((sum, part) => sum + part.vertices.length / 9, 0);
  process.stdout.write(
    `${path}\n` +
      `  closed ${x.toFixed(1)} x ${y.toFixed(1)} x ${z.toFixed(1)} mm\n` +
      `  plate ${book.plateSizeMm.x.toFixed(1)} x ${book.plateSizeMm.y.toFixed(1)} mm, ${triangles} triangles\n`
  );
}

await main();
