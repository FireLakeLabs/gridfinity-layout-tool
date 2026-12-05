import { planBookInlays } from '@/shared/utils/bookInlays';
import { getTypeMeasurer } from '../generators/textBuilder';
import { matchingBookBin } from '@/shared/utils/bookBinParams';
import { planFilledBookPlates } from '@/shared/utils/bookBinPlates';
import { resolveBookPlan } from '@/shared/utils/bookPlan';
import { invalidBookBins } from '@/shared/utils/bookBins';
import type { ExportBookMeshMessage } from '../../bridge/messages';
import { buildBookBinPlateFiles } from '../../export/bookBinExport';
import { buildBookPlateFiles, packBookPlateFiles } from '../../export/bookExport';
import { generateBin, getLastSolid } from '../generators/binGenerator';
import { meshBookSolid } from '../generators/book/bookMesh';
import { classifyExportError, runExport } from './workerContext';

export function serializeBookMesh({
  structure,
  parts,
  bed,
}: Omit<ExportBookMeshMessage['payload'], 'requestId'>) {
  const plan = resolveBookPlan(structure);
  const layout = planFilledBookPlates(plan, bed);
  if (!layout.view.fits || invalidBookBins(plan.structure).size) {
    throw new Error('The book or its bins do not fit the selected plates');
  }
  const { inlays } = planBookInlays(plan, getTypeMeasurer());
  const files = buildBookPlateFiles(plan, parts, layout.shell, bed, inlays);
  files.push(
    ...buildBookBinPlateFiles(
      plan,
      layout,
      (bin) => {
        generateBin(matchingBookBin(plan, bin), undefined, true);
        const solid = getLastSolid();
        if (!solid) throw new Error('Missing generated book bin');
        return meshBookSolid(solid);
      },
      bed
    )
  );
  const file = packBookPlateFiles(plan, files);
  return { data: new Uint8Array(file.data).buffer, fileName: file.fileName };
}

export async function handleBookMeshExport({ payload }: ExportBookMeshMessage): Promise<void> {
  await runExport(
    payload.requestId,
    'BOOK_FILE_EXPORT_RESULT',
    () => Promise.resolve(serializeBookMesh(payload)),
    'Book mesh export failed',
    ({ data }) => [data],
    classifyExportError
  );
}
