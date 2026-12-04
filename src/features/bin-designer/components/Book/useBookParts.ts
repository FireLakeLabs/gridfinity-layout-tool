import { useMemo } from 'react';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { listBookBodies, listBookShellBodies } from '@/shared/utils/bookBodies';
import { splitBookMesh } from '@/shared/utils/bookMesh';
import type { BookPartMesh } from '@/shared/utils/bookMesh';
import type { BookPlan } from '@/shared/utils/bookPlan';
import { buildBookProxyMesh } from '@/shared/utils/bookProxy';
import { bookGeometryKey } from '@/shared/utils/bookGeometryKey';
import { bookPartsMatch } from '@/shared/utils/bookView';

export interface BookParts {
  /** One mesh a body, in `listBookBodies` order, each in the frame it is built in. */
  readonly parts: readonly BookPartMesh[];
  /** False while plain boxes stand in for the worker's mesh. */
  readonly exact: boolean;
}

export function chooseBookParts(
  proxy: readonly BookPartMesh[],
  finished: readonly BookPartMesh[] | null
): BookParts {
  return finished && bookPartsMatch(finished.slice(0, proxy.length), proxy)
    ? { parts: finished, exact: true }
    : { parts: proxy, exact: false };
}

/**
 * The bodies to draw for `plan`: the worker's finished mesh when it is this
 * plan's book, else boxes built here, so a size change shows at once.
 */
export function useBookParts(plan: BookPlan): BookParts {
  const bodyCount = listBookBodies(plan.structure).length;
  const shellCount = listBookShellBodies(plan.structure).length;
  const key = bookGeometryKey(plan.structure);
  const proxy = useMemo(
    () => splitBookMesh(buildBookProxyMesh(plan), shellCount) ?? [],
    [plan, shellCount]
  );
  const mesh = useDesignerStore((s) =>
    s.generation.status === 'complete' &&
    !s.generation.isDraft &&
    s.generation.mesh?.bookGeometryKey === key
      ? s.generation.mesh
      : null
  );
  const finished = useMemo(() => (mesh ? splitBookMesh(mesh, bodyCount) : null), [mesh, bodyCount]);
  return useMemo(() => chooseBookParts(proxy, finished), [proxy, finished]);
}
