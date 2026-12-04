import { zipSync } from 'fflate';
import { GenerationBridge } from '@/shared/generation/bridge';
import { deliverExport } from '@/shared/exportDestination/deliverExport';
import { invalidBookBins } from '@/shared/utils/bookBins';
import type { BatchBook } from '@/shared/types/bookBatch';

export type BatchFormat = '3mf' | 'stl' | 'step';

export async function exportBookBatch(
  books: readonly BatchBook[],
  format: BatchFormat,
  signal: AbortSignal,
  progress: (done: number, total: number) => void
): Promise<'done' | 'doesNotFit'> {
  signal.throwIfAborted();
  if (books.some(({ structure }) => invalidBookBins(structure).size > 0)) return 'doesNotFit';
  const bridge = new GenerationBridge();
  const cancel = () => bridge.destroy();
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const placements = await bridge.planBookBatch({ books, reserveTower: format === '3mf' });
    if (!placements?.length) return 'doesNotFit';
    const files: Record<string, Uint8Array> = {};
    progress(0, placements.length);
    for (const [index, plate] of placements.entries()) {
      signal.throwIfAborted();
      const active = [...new Set(plate.map(({ book }) => book))];
      const { data } = await bridge.exportBookBatchPlate({
        books: active.map((i) => books[i]),
        placements: plate.map((p) => ({ ...p, book: active.indexOf(p.book) })),
        format,
      });
      files[`books_plate_${index + 1}.${format}`] = new Uint8Array(data);
      progress(index + 1, placements.length);
    }
    signal.throwIfAborted();
    const bytes = zipSync(files, { level: 0 });
    await deliverExport(
      new Blob([new Uint8Array(bytes)], { type: 'application/zip' }),
      `books_${format}_plates.zip`
    );
    return 'done';
  } finally {
    signal.removeEventListener('abort', cancel);
    bridge.destroy();
  }
}
