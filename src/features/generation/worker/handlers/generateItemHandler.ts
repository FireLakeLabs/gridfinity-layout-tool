/**
 * Handlers for the generic item-type messages. `GENERATE_ITEM` resolves the
 * registered generator by `item.structure.kind` and runs it through the shared
 * `runGeneration` machinery (cancellation, progress, perf, MESH_RESULT).
 * `EXPORT_ITEM` mirrors the baseplate export via `runExport`.
 */
import type { GenerateItemMessage, ExportItemMessage } from '../../bridge/types';
import { loadItemGenerator } from '../items/generatorRegistry';
import {
  runGeneration,
  runExport,
  reportProgress,
  getActiveRequestId,
  classifyExportError,
  formatError,
  respond,
} from './workerContext';

let pendingBookRequest: string | undefined;

export function cancelPendingBookGeneration(requestId: string): void {
  if (pendingBookRequest === requestId) pendingBookRequest = undefined;
}

export async function handleGenerateItem(message: GenerateItemMessage): Promise<void> {
  const { item, requestId } = message.payload;
  const isBook = item.structure.kind === 'book';
  pendingBookRequest = isBook ? requestId : undefined;
  const superseded = (): boolean => {
    if (!isBook || pendingBookRequest === requestId) return false;
    respond({ type: 'ERROR', requestId, error: 'Generation cancelled' });
    return true;
  };
  if (isBook) {
    // Synchronous booleans can leave several edits queued. Yield to the
    // message queue before starting another book so its CANCEL can land.
    await new Promise<void>((resolve) => setTimeout(resolve, 20));
    if (superseded()) return;
  }
  // Async pre-pass (asset decode, module load) — must complete before the
  // strictly synchronous runGeneration pipeline starts. A pre-pass failure
  // must respond ERROR here: nothing downstream would, and the bridge would
  // hang until its generation timeout hard-resets the worker.
  let generator: Awaited<ReturnType<typeof loadItemGenerator>>;
  try {
    generator = await loadItemGenerator(item.structure.kind);
    if (superseded()) return;
    await generator.prepare?.(item);
  } catch (e) {
    if (superseded()) return;
    if (isBook) pendingBookRequest = undefined;
    respond({ type: 'ERROR', requestId, error: formatError(e) });
    return;
  }
  if (superseded()) return;
  if (isBook) pendingBookRequest = undefined;
  runGeneration(
    (signal) =>
      generator.generate(
        item,
        (stage, progress) => {
          if (getActiveRequestId() !== requestId) return;
          reportProgress(requestId, stage as 'base' | 'shell' | 'features' | 'merge', progress);
        },
        false,
        signal
      ),
    requestId,
    'ItemGen',
    true
  );
}

export async function handleExportItem(message: ExportItemMessage): Promise<void> {
  const { item, requestId, format, tolerance, angularTolerance, bookBed } = message.payload;
  await runExport(
    requestId,
    'BASEPLATE_EXPORT_RESULT',
    async () => {
      // Same pre-pass as generation (fonts, decoded assets): an export can land
      // on a worker that never generated this item.
      const generator = await loadItemGenerator(item.structure.kind);
      await generator.prepare?.(item);
      const result = await generator.export(item, format, tolerance, angularTolerance, bookBed);
      return { data: result.data, format, fileName: result.fileName };
    },
    'Item export failed',
    (p) => [p.data],
    classifyExportError
  );
}
