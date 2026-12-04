import type { BookBin, BookItemStructure } from '@/shared/types/book';
import { listBookBodies, listBookShellBodies } from '@/shared/utils/bookBodies';
import { bookBinPosition, bookBinSizeKey, matchingBookBin } from '@/shared/utils/bookBinParams';
import { BOOK_FACE_TAG_BASE } from '@/shared/utils/bookMesh';
import type { BookJoinedMesh, BookPartMesh } from '@/shared/utils/bookMesh';
import { resolveBookPlan } from '@/shared/utils/bookPlan';
import { buildBookProxyMesh } from '@/shared/utils/bookProxy';
import { cachedMesh } from '../../core/cache';
import type { MeshCacheOptions } from '../../core/cache';

export interface BookMeshOptions extends MeshCacheOptions {
  readonly draft?: boolean;
}

type Body = ReturnType<typeof listBookBodies>[number];

export interface BookDesignMesh {
  readonly mesh: BookJoinedMesh;
  readonly bodies: readonly (Body & { readonly tag: number; readonly color: string })[];
  readonly bins: readonly {
    readonly bin: BookBin;
    readonly mesh: BookPartMesh;
    readonly position: readonly [number, number, number];
    readonly color: string;
  }[];
  readonly quality: 'exact' | 'draft';
  readonly cacheHit: boolean;
}

/** The shell uses the app's print frames. Bins carry their assembled offsets. */
export async function buildBookDesignMesh(
  design: BookItemStructure,
  options: BookMeshOptions = {}
): Promise<BookDesignMesh> {
  const plan = resolveBookPlan(design);
  const structure = plan.structure;
  const bodies = (options.draft ? listBookShellBodies(structure) : listBookBodies(structure)).map(
    (body, index) => ({
      ...body,
      tag: BOOK_FACE_TAG_BASE + index,
      color: structure.colors[body.toolhead],
    })
  );
  if (options.draft) {
    return { mesh: buildBookProxyMesh(plan), bodies, bins: [], quality: 'draft', cacheHit: false };
  }
  // Art rings and decoration arrays retain their order. Object keys do not affect the mesh.
  const key = JSON.stringify(structure, (_name, value: unknown) => {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));
  });
  const { value, cacheHit } = await cachedMesh('book', key, options, async () => {
    const { prepareBookKernel } = await import('./kernel');
    await prepareBookKernel(structure);
    const { meshBookBox } = await import('@/features/generation/worker/generators/book/bookBox');
    const mesh = meshBookBox(plan);
    const binMeshes = new Map<string, BookPartMesh>();
    if (structure.bins.length > 0) {
      const { generateBin, getLastSolid } =
        await import('@/features/generation/worker/generators/binGenerator');
      const { meshBookSolid } =
        await import('@/features/generation/worker/generators/book/bookMesh');
      for (const bin of structure.bins) {
        const size = bookBinSizeKey(bin);
        if (binMeshes.has(size)) continue;
        generateBin(matchingBookBin(plan, bin), undefined, true);
        const solid = getLastSolid();
        if (!solid) throw new Error('Missing generated book bin');
        binMeshes.set(size, meshBookSolid(solid));
      }
    }
    return { mesh, binMeshes };
  });
  const bins = structure.bins.map((bin) => {
    const mesh = value.binMeshes.get(bookBinSizeKey(bin));
    if (!mesh) throw new Error(`Missing mesh for bin "${bin.id}"`);
    return {
      bin,
      mesh,
      position: bookBinPosition(plan, bin),
      color: structure.colors[bin.toolhead],
    };
  });
  return { mesh: value.mesh, bodies, bins, quality: 'exact', cacheHit };
}
