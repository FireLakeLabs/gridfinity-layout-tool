import { classifyExportError, runExport } from './workerContext';
import { planBookBatch } from '@/shared/utils/bookBatchPlates';
import type { ExportBookBatchPlateMessage, PlanBookBatchMessage } from '../../bridge/messages';
import { exportBookBatchPlate } from '../generators/book/bookBatchExport';

export async function handlePlanBookBatch({ payload }: PlanBookBatchMessage): Promise<void> {
  await runExport(
    payload.requestId,
    'BOOK_BATCH_PLAN_RESULT',
    () => Promise.resolve({ plates: planBookBatch(payload.books, payload.reserveTower) }),
    'Book batch planning failed',
    () => [],
    classifyExportError
  );
}

export async function handleBookBatchPlate({
  payload,
}: ExportBookBatchPlateMessage): Promise<void> {
  await runExport(
    payload.requestId,
    'BOOK_FIT_KIT_EXPORT_RESULT',
    async () => ({ data: await exportBookBatchPlate(payload), fileName: '' }),
    'Book batch plate export failed',
    ({ data }) => [data],
    classifyExportError
  );
}
