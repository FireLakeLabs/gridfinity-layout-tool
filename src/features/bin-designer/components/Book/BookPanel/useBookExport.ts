/**
 * Export a book box. The 3MF is written here, from the worker's finished mesh
 * the preview already shows, one file per print plate. STL and STEP come from
 * the worker, which fuses each printed piece into one solid.
 */
import { useCallback, useState } from 'react';
import { useToastStore } from '@/core/store/toast';
import { useTranslation } from '@/i18n';
import { useDesignerStore } from '@/features/bin-designer/store';
import type { DesignerState } from '@/features/bin-designer/types';
import { deliverExport } from '@/shared/exportDestination/deliverExport';
import { primeExportFolder } from '@/shared/exportDestination/exportFolder';
import {
  buildBookBinPlateFiles,
  buildBookPlateFiles,
  packBookPlateFiles,
} from '@/shared/generation/export';
import { bridgeManager } from '@/shared/generation/bridge';
import { FORMAT_MIME_TYPES } from '@/shared/generation/exportUtils';
import type { BookItemStructure } from '@/shared/types/book';
import { listBookBodies, listBookShellBodies } from '@/shared/utils/bookBodies';
import { splitBookMesh } from '@/shared/utils/bookMesh';
import type { BookPartMesh } from '@/shared/utils/bookMesh';
import { resolveBookPlan } from '@/shared/utils/bookPlan';
import { planFilledBookPlates } from '@/shared/utils/bookBinPlates';
import { matchingBookBin } from '@/shared/utils/bookBinParams';
import { invalidBookBins } from '@/shared/utils/bookBins';
import type { BookBedSize } from '@/shared/utils/bookPlates';
import { buildBookProxyMesh } from '@/shared/utils/bookProxy';
import { bookGeometryKey } from '@/shared/utils/bookSettings';
import { bookPartsMatch } from '@/shared/utils/bookView';

export type BookExportFormat = '3mf' | 'stl' | 'step' | 'fitKit';

/** The largest book takes a few seconds to build; this is for a worker that never answers. */
const BOOK_MESH_WAIT_MS = 180_000;

/**
 * The worker's finished mesh of `structure`, as bodies. Waits for a build in
 * flight instead of asking for another: the bridge has one generation channel,
 * and a second request would cancel the one the preview is waiting on.
 */
export function waitForBookParts(
  structure: BookItemStructure,
  timeoutMs: number = BOOK_MESH_WAIT_MS
): Promise<readonly BookPartMesh[]> {
  const bodyCount = listBookBodies(structure).length;
  const shellCount = listBookShellBodies(structure).length;
  const proxy = splitBookMesh(buildBookProxyMesh(resolveBookPlan(structure)), shellCount) ?? [];
  const key = bookGeometryKey(structure);
  const read = (state: DesignerState): readonly BookPartMesh[] | Error | null => {
    if (state.structure !== structure) {
      return new Error('The book changed while its mesh was being built');
    }
    const { status, isDraft, mesh } = state.generation;
    if (mesh?.bookGeometryKey !== key) return null;
    if (status === 'error') return new Error(mesh.error ?? 'The book could not be built');
    if (status !== 'complete' || isDraft) return null;
    const parts = splitBookMesh(mesh, bodyCount);
    return parts && bookPartsMatch(parts.slice(0, shellCount), proxy) ? parts : null;
  };
  return new Promise((resolve, reject) => {
    const settle = (outcome: readonly BookPartMesh[] | Error): void => {
      if (outcome instanceof Error) reject(outcome);
      else resolve(outcome);
    };
    const now = read(useDesignerStore.getState());
    if (now) {
      settle(now);
      return;
    }
    const unsubscribe = useDesignerStore.subscribe((state) => {
      const outcome = read(state);
      if (!outcome) return;
      clearTimeout(timer);
      unsubscribe();
      settle(outcome);
    });
    const timer = setTimeout(() => {
      unsubscribe();
      reject(new Error('Timed out waiting for the book mesh'));
    }, timeoutMs);
  });
}

export interface BookExport {
  /** The format being written, so its button can say so and the others can wait. */
  readonly exporting: BookExportFormat | null;
  readonly exportBook: (format: BookExportFormat) => Promise<void>;
}

export function useBookExport(bed: BookBedSize): BookExport {
  const t = useTranslation();
  const addToast = useToastStore((s) => s.addToast);
  const [exporting, setExporting] = useState<BookExportFormat | null>(null);

  const exportBook = useCallback(
    async (format: BookExportFormat): Promise<void> => {
      const { structure, envelope } = useDesignerStore.getState();
      if (structure?.kind !== 'book' || !envelope) return;
      primeExportFolder();
      setExporting(format);
      let acquired = false;
      try {
        if (format !== 'fitKit' && invalidBookBins(structure).size) {
          throw new Error('The book has bins outside its pocket grid');
        }
        if (format === '3mf') {
          const plan = resolveBookPlan(structure);
          const layout = planFilledBookPlates(plan, bed);
          if (layout.bins.length > 0 && !layout.view.fits)
            throw new Error('The book exceeds the print bed');
          const parts = await waitForBookParts(structure);
          const files = buildBookPlateFiles(plan, parts, layout.shell, bed);
          if (layout.bins.length > 0) {
            const bridge = await bridgeManager.acquire();
            acquired = true;
            files.push(
              ...(await buildBookBinPlateFiles(
                plan,
                layout,
                async (bin) => (await bridge.exportBin(matchingBookBin(plan, bin), 'stl')).data
              ))
            );
          }
          const file = packBookPlateFiles(plan, files);
          const type = files.length === 1 ? FORMAT_MIME_TYPES['3mf'] : 'application/zip';
          void deliverExport(new Blob([new Uint8Array(file.data)], { type }), file.fileName);
          return;
        }
        const bridge = await bridgeManager.acquire();
        acquired = true;
        const result =
          format === 'fitKit'
            ? await bridge.exportBookFitKit()
            : await bridge.exportItem({ envelope, structure }, format, { bookBed: bed });
        const type = result.fileName.endsWith('.step') ? FORMAT_MIME_TYPES.step : 'application/zip';
        void deliverExport(new Blob([result.data], { type }), result.fileName);
      } catch {
        addToast(t('workshop.export.failed'), 'error');
      } finally {
        if (acquired) bridgeManager.release();
        setExporting(null);
      }
    },
    [addToast, bed, t]
  );

  return { exporting, exportBook };
}
