import { isOk } from '@/core/result';
import { parseSTLBinary } from '@/shared/generation/stlParser';
import type { BookBin } from '@/shared/types/book';
import type { FilledBookPlates } from '@/shared/utils/bookBinPlates';
import { bookBinSizeKey } from '@/shared/utils/bookBinParams';
import { bookFileStem } from '@/shared/utils/bookBodies';
import { bookTriangleSoup } from '@/shared/utils/bookMesh';
import { bookPlacementMove } from '@/shared/utils/bookMoves';
import type { BookPlan } from '@/shared/utils/bookPlan';
import type { BookPlateFile } from './bookExport';
import { build3MFMultiPartBuffer } from './threemfMultiPart';
import type { ThreeMFPiece } from './threemfMultiPart';

export async function buildBookBinPlateFiles(
  plan: BookPlan,
  layout: FilledBookPlates,
  loadStl: (bin: BookBin) => Promise<ArrayBuffer>
): Promise<BookPlateFile[]> {
  const cache = new Map<string, Float32Array>();
  const files: BookPlateFile[] = [];
  const stem = bookFileStem(plan.structure);
  for (const { placements } of layout.bins) {
    const pieces: ThreeMFPiece[] = [];
    for (const p of placements) {
      const key = bookBinSizeKey(p.bin);
      let vertices = cache.get(key);
      if (!vertices) {
        const parsed = parseSTLBinary(await loadStl(p.bin));
        if (!isOk(parsed)) throw new Error('Could not read generated bin STL');
        vertices = parsed.value.vertices;
        cache.set(key, vertices);
      }
      const name = p.bin.label || key;
      const indices = Array.from({ length: vertices.length / 3 }, (_, i) => i);
      pieces.push({
        name,
        parts: [
          {
            name,
            extruder: p.bin.toolhead,
            ...bookTriangleSoup(vertices, indices, bookPlacementMove(p)),
          },
        ],
      });
    }
    files.push({
      fileName: `${stem}_bins_${files.length + 1}.3mf`,
      data: build3MFMultiPartBuffer(pieces, { name: 'Book box' }),
    });
  }
  return files;
}
