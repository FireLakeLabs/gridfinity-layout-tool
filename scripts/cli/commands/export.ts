import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';
import { BOOK_U1_BED } from '@/shared/utils/bookBinParams';
import { buildBookPlateFiles } from '@/features/generation/export/bookExport';
import { buildBookBinPlateFiles } from '@/features/generation/export/bookBinExport';
import {
  EXPORT_TOLERANCE,
  EXPORT_ANGULAR_TOLERANCE_RAD,
} from '@/features/generation/worker/generators/utils/tolerances';
import { splitBookMesh } from '@/shared/utils/bookMesh';
import type { BookBedSize } from '@/shared/utils/bookPlates';
import { cacheOptions, parseBed } from '../core/args';
import type { Command, CommandOptions } from '../core/args';
import { loadDesign } from '../core/design';
import type { ResolvedBookDesign } from '../core/design';
import { inspectBook, requireBed } from '../core/inspect';
import { buildBookDesignMesh } from '../core/mesh';
import { cacheOptionsFromArgs } from '../core/cache';
import { UserError, userError } from '../core/result';

interface PlateFile {
  readonly fileName: string;
  readonly data: Uint8Array;
  readonly triangleCount: number | null;
}

function count3mfTriangles(data: Uint8Array): number {
  const entries = unzipSync(data, { filter: ({ name }) => name.endsWith('.model') });
  return Object.values(entries).reduce(
    (count, xml) => count + (strFromU8(xml).match(/<triangle\s/g)?.length ?? 0),
    0
  );
}

async function export3mf(
  book: ResolvedBookDesign,
  summary: Awaited<ReturnType<typeof inspectBook>>,
  bed: BookBedSize,
  options: CommandOptions
) {
  const { plan, layout } = summary;
  const { mesh, bodies, bins, cacheHit } = await buildBookDesignMesh(
    book.structure,
    cacheOptionsFromArgs(options)
  );
  const parts = splitBookMesh(mesh, bodies.length);
  if (!parts) throw new Error('The book mesh does not hold its bodies');
  const binMeshes = new Map(bins.map(({ bin, mesh: part }) => [bin.id, part]));
  const files = [
    ...buildBookPlateFiles(plan, parts, layout.shell, bed),
    ...buildBookBinPlateFiles(
      plan,
      layout,
      (bin) => {
        const part = binMeshes.get(bin.id);
        if (!part) throw new Error(`Missing mesh for bin "${bin.id}"`);
        return part;
      },
      bed
    ),
  ].map((file) => ({ ...file, triangleCount: count3mfTriangles(file.data) }));
  return { files, cacheHit };
}

async function exportSolid(
  summary: Awaited<ReturnType<typeof inspectBook>>,
  format: 'stl' | 'step',
  bed: BookBedSize
): Promise<{ files: PlateFile[]; cacheHit: null }> {
  const { plan } = summary;
  const { prepareBookKernel } = await import('../core/kernel');
  await prepareBookKernel(plan.structure);
  const { exportFilledBook } =
    await import('@/features/generation/worker/generators/book/bookFilledExport');
  const { data } = await exportFilledBook(
    plan,
    format,
    EXPORT_TOLERANCE,
    EXPORT_ANGULAR_TOLERANCE_RAD,
    bed
  );
  const files = Object.entries(unzipSync(new Uint8Array(data))).map(([fileName, bytes]) => ({
    fileName,
    data: bytes,
    triangleCount:
      format === 'stl'
        ? new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(80, true)
        : null,
  }));
  return { files, cacheHit: null };
}

export async function exportDesign([path]: readonly string[], options: CommandOptions) {
  if (typeof options.output !== 'string' || !options.output)
    userError('Supply an output directory with -o', '--output');
  const format = options.format ?? '3mf';
  if (format !== '3mf' && format !== 'stl' && format !== 'step') {
    userError('Format must be 3mf, stl or step', '--format');
  }
  const bed = parseBed(options.bed, BOOK_U1_BED);
  const design = await loadDesign(path);
  const summaries = [];
  for (const book of design.books) {
    const inspected = await inspectBook(book, bed);
    requireBed(inspected);
    if (inspected.lettering.length) throw new UserError(inspected.lettering);
    summaries.push(inspected);
  }
  const out = resolve(options.output);
  const books = [];
  for (const [index, book] of design.books.entries()) {
    const summary = summaries[index];
    const { files, cacheHit } =
      format === '3mf'
        ? await export3mf(book, summary, bed, options)
        : await exportSolid(summary, format, bed);
    const dir = design.kind === 'book-series' ? join(out, `book-${index + 1}`) : out;
    await mkdir(dir, { recursive: true });
    const written = [];
    for (const [plate, { fileName, data, triangleCount }] of files.entries()) {
      const filePath = join(dir, fileName);
      await writeFile(filePath, data);
      written.push({
        path: filePath,
        sizeMm: summary.layout.view.plates[plate].sizeMm,
        triangleCount,
      });
    }
    books.push({ ...summary.report, cacheHit, files: written });
  }
  return { kind: design.kind, format, books };
}

export const command: Command = {
  usage:
    'gridfinity export <design.json> -o <dir> [--format 3mf|stl|step] [--bed WxD] [--cache-dir DIR | --no-cache]',
  summary:
    'Write one file per plate. Defaults to 3MF and a 270x270 mm bed. GRIDFINITY_CACHE_DIR overrides the default mesh cache location.',
  positionals: 1,
  options: {
    output: { type: 'string', short: 'o' },
    format: { type: 'string' },
    bed: { type: 'string' },
    ...cacheOptions,
  },
  run: exportDesign,
};
