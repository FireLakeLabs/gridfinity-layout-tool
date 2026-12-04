import { zipSync } from 'fflate';
import type { ExportBookFitKitMessage } from '../../bridge/types';
import { ensureFontsLoaded } from '../wasmInstantiator';
import { classifyExportError, runExport } from './workerContext';

export async function handleExportBookFitKit(message: ExportBookFitKitMessage): Promise<void> {
  await runExport(
    message.payload.requestId,
    'BOOK_FIT_KIT_EXPORT_RESULT',
    async () => {
      const { buildBookFitKitFiles, BOOK_FIT_KIT_FONTS } =
        await import('../generators/book/fitKitFiles');
      await ensureFontsLoaded(BOOK_FIT_KIT_FONTS);
      const zip = zipSync(buildBookFitKitFiles(), { level: 0 });
      return {
        data: zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength),
        fileName: 'book_fit_kit.zip',
      };
    },
    'Book Fit Kit export failed',
    (result) => [result.data],
    classifyExportError
  );
}
