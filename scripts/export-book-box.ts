/**
 * Write a book box's print plates as 3MF without the app, one file a plate.
 *
 *   pnpm exec tsx --tsconfig tsconfig.app.json scripts/export-book-box.ts <out-dir> [columns rows heightUnits [magnetId [bedX bedY]]]
 *
 * The bed defaults to the Snapmaker U1's. Run it from the repo root: the
 * kernel's WASM is read relative to the working directory.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { initOcctWasmKernel } from '@/features/generation/worker/generators/__kernel-tests__/kernelInit';
import { meshBookBox } from '@/features/generation/worker/generators/book/bookBox';
import { buildBookPlateFiles } from '@/features/generation/export/bookExport';
import { listBookBodies } from '@/shared/utils/bookBodies';
import { splitBookMesh } from '@/shared/utils/bookMesh';
import { resolveBookPlan } from '@/shared/utils/bookPlan';
import { planBookPlates } from '@/shared/utils/bookPlates';

const U1_BED_MM = 270;

async function main(): Promise<void> {
  const args: readonly (string | undefined)[] = process.argv.slice(2);
  const [dir, columns, rows, heightUnits, magnetId, bedX, bedY] = args;
  const outDir = resolve(dir ?? '.');
  mkdirSync(outDir, { recursive: true });
  await initOcctWasmKernel();
  const plan = resolveBookPlan({
    ...(columns !== undefined ? { columns: Number(columns) } : {}),
    ...(rows !== undefined ? { rows: Number(rows) } : {}),
    ...(heightUnits !== undefined ? { heightUnits: Number(heightUnits) } : {}),
    ...(magnetId !== undefined ? { magnetId } : {}),
  });
  const bed = {
    x: bedX !== undefined ? Number(bedX) : U1_BED_MM,
    y: bedY !== undefined ? Number(bedY) : U1_BED_MM,
  };
  const joined = meshBookBox(plan);
  const parts = splitBookMesh(joined, listBookBodies(plan.structure).length);
  if (!parts) throw new Error('The book mesh does not hold its bodies');
  const layout = planBookPlates(plan, bed);
  const { x, y, z } = plan.closedSizeMm;
  process.stdout.write(
    `closed ${x.toFixed(1)} x ${y.toFixed(1)} x ${z.toFixed(1)} mm, ${joined.indices.length / 3} triangles\n`
  );
  if (!layout.fits) {
    process.stdout.write(`  a piece is larger than the ${bed.x} x ${bed.y} mm bed\n`);
  }
  buildBookPlateFiles(plan, parts, layout, bed).forEach((file, index) => {
    const path = resolve(outDir, file.fileName);
    writeFileSync(path, file.data);
    const size = layout.plates[index].sizeMm;
    process.stdout.write(`${path}\n  plate ${size.x.toFixed(1)} x ${size.y.toFixed(1)} mm\n`);
  });
}

await main();
