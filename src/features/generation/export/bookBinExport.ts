import type { BookBin } from '@/shared/types/book';
import type { BookPartMesh } from '@/shared/utils/bookMesh';
import type { FilledBookPlates } from '@/shared/utils/bookBinPlates';
import { bookBinSizeKey } from '@/shared/utils/bookBinParams';
import { bookFileStem } from '@/shared/utils/bookBodies';
import { bookTriangleSoup } from '@/shared/utils/bookMesh';
import { bookPlacementMove } from '@/shared/utils/bookMoves';
import type { BookPlan } from '@/shared/utils/bookPlan';
import type { BookBedSize } from '@/shared/utils/bookPlates';
import type { BookPlateFile } from './bookExport';
import { build3MFMultiPartBuffer } from './threemfMultiPart';
import type { ThreeMFPiece } from './threemfMultiPart';

export function buildBookBinPlateFiles(
  plan: BookPlan,
  layout: FilledBookPlates,
  loadMesh: (bin: BookBin) => Pick<BookPartMesh, 'vertices' | 'indices'>,
  bed: BookBedSize
): BookPlateFile[] {
  const cache = new Map<string, ReturnType<typeof loadMesh>>();
  const files: BookPlateFile[] = [];
  const stem = bookFileStem(plan.structure);
  for (const { placements } of layout.bins) {
    const pieces: ThreeMFPiece[] = [];
    for (const p of placements) {
      const key = bookBinSizeKey(p.bin);
      let mesh = cache.get(key);
      if (!mesh) {
        mesh = loadMesh(p.bin);
        cache.set(key, mesh);
      }
      const name = p.bin.label || key;
      pieces.push({
        name,
        parts: [
          {
            name,
            extruder: p.bin.toolhead,
            ...bookTriangleSoup(mesh.vertices, mesh.indices, bookPlacementMove(p)),
          },
        ],
      });
    }
    files.push({
      fileName: `${stem}_bins_${files.length + 1}.3mf`,
      data: build3MFMultiPartBuffer(pieces, {
        name: 'Book box',
        bedCenter: { x: bed.x / 2, y: bed.y / 2 },
      }),
    });
  }
  return files;
}
