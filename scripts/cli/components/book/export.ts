import { unzipSync, strFromU8 } from 'fflate';
import { buildBookPlateFiles } from '@/features/generation/export/bookExport';
import { buildBookBinPlateFiles } from '@/features/generation/export/bookBinExport';
import {
  EXPORT_TOLERANCE,
  EXPORT_ANGULAR_TOLERANCE_RAD,
} from '@/features/generation/worker/generators/utils/tolerances';
import { splitBookMesh } from '@/shared/utils/bookMesh';
import type { BookBedSize } from '@/shared/utils/bookPlates';
import { buildBookProxyMesh } from '@/shared/utils/bookProxy';
import { bookPartsMatch } from '@/shared/utils/bookView';
import { listBookShellBodies } from '@/shared/utils/bookBodies';
import type { MeshCacheOptions } from '../../core/cache';
import type { ResolvedBookDesign } from './design';
import type { inspectBook } from './inspect';
import { buildBookDesignMesh } from './mesh';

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

export async function export3mf(
  book: ResolvedBookDesign,
  summary: Awaited<ReturnType<typeof inspectBook>>,
  bed: BookBedSize,
  options: MeshCacheOptions
) {
  const { plan, layout } = summary;
  const { mesh, bodies, bins, cacheHit } = await buildBookDesignMesh(book.structure, options);
  const parts = splitBookMesh(mesh, bodies.length);
  if (!parts) throw new Error('The book mesh does not hold its bodies');
  const shellCount = listBookShellBodies(plan.structure).length;
  const proxy = splitBookMesh(buildBookProxyMesh(plan), shellCount);
  if (!proxy || !bookPartsMatch(parts.slice(0, shellCount), proxy)) {
    throw new Error('Exact shell parts do not match the Book box proxy');
  }
  const binMeshes = new Map(bins.map(({ bin, mesh: part }) => [bin.id, part]));
  const files = [
    ...buildBookPlateFiles(plan, parts, layout.shell, bed, summary.inlays),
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

export async function exportSolid(
  structure: ResolvedBookDesign['structure'],
  format: 'stl' | 'step',
  bed: BookBedSize
): Promise<{ files: PlateFile[]; cacheHit: null }> {
  const { prepareBookKernel } = await import('./kernel');
  await prepareBookKernel(structure);
  const { exportBook } = await import('@/features/generation/worker/generators/book/bookGenerator');
  const { data, fileName } = await exportBook(
    structure,
    format,
    EXPORT_TOLERANCE,
    EXPORT_ANGULAR_TOLERANCE_RAD,
    bed
  );
  const unpacked = fileName.endsWith('.zip')
    ? unzipSync(new Uint8Array(data))
    : { [fileName]: new Uint8Array(data) };
  const files = Object.entries(unpacked).map(([fileName, bytes]) => ({
    fileName,
    data: bytes,
    triangleCount:
      format === 'stl'
        ? new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(80, true)
        : null,
  }));
  return { files, cacheHit: null };
}
