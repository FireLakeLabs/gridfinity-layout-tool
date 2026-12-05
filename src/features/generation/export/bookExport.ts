import { zipSync } from 'fflate';
import { build3MFMultiPartBuffer } from './threemfMultiPart';
import type { ThreeMFPiece } from './threemfMultiPart';
import {
  bookBodyName,
  BOOK_PIECE_FILE_SUFFIX,
  BOOK_PIECE_NAMES,
  bookFileStem,
  listBookBodies,
} from '@/shared/utils/bookBodies';
import type { BookInlay } from '@/shared/utils/bookInlays';
import { bookFirstLayer } from '@/shared/utils/bookFirstLayer';
import { bookTriangleSoup } from '@/shared/utils/bookMesh';
import type { BookPartMesh } from '@/shared/utils/bookMesh';
import { bookPlacementMove } from '@/shared/utils/bookMoves';
import type { BookPlan } from '@/shared/utils/bookPlan';
import type { BookBedSize, BookPlate, BookPlateLayout } from '@/shared/utils/bookPlates';

export interface BookPlateFile {
  readonly fileName: string;
  readonly data: Uint8Array;
}

/** `parts` are the book's bodies in `listBookBodies` order, each in its printed frame. */
export function bookPlatePieces(
  plan: BookPlan,
  parts: readonly Pick<BookPartMesh, 'vertices' | 'indices'>[],
  plate: BookPlate
): ThreeMFPiece[] {
  const bodies = listBookBodies(plan.structure);
  if (parts.length !== bodies.length) {
    throw new Error(`A book has ${bodies.length} bodies, and the mesh holds ${parts.length}`);
  }
  return plate.placements.map((placement) => {
    const move = bookPlacementMove(placement);
    return {
      name: BOOK_PIECE_NAMES[placement.piece],
      parts: bodies.flatMap((body, index) =>
        body.piece === placement.piece
          ? [
              {
                name: bookBodyName(body.role, plan.structure),
                extruder: body.toolhead,
                ...bookTriangleSoup(parts[index].vertices, parts[index].indices, move),
              },
            ]
          : []
      ),
    };
  });
}

export function buildBookPlateFiles(
  plan: BookPlan,
  parts: readonly Pick<BookPartMesh, 'vertices' | 'indices'>[],
  layout: BookPlateLayout,
  bed?: BookBedSize,
  inlays?: readonly BookInlay[]
): BookPlateFile[] {
  const stem = bookFileStem(plan.structure);
  return layout.plates.map((plate) => {
    const suffix =
      layout.plates.length === 1
        ? ''
        : `_${plate.placements.map((p) => BOOK_PIECE_FILE_SUFFIX[p.piece]).join('_')}`;
    return {
      fileName: `${stem}${suffix}.3mf`,
      data: build3MFMultiPartBuffer(bookPlatePieces(plan, parts, plate), {
        name: 'Book box',
        bedCenter: bed && { x: bed.x / 2, y: bed.y / 2 },
        firstLayerOrder: bookFirstLayer(
          plan.structure,
          plate.placements.map((p) => p.piece),
          inlays
        ).order,
      }),
    };
  });
}

/**
 * One download for a book: its plate file, or a zip of them when it has
 * several. A browser asks before letting a page save a second file.
 */
export function packBookPlateFiles(plan: BookPlan, files: readonly BookPlateFile[]): BookPlateFile {
  if (files.length === 1) return files[0];
  const entries: { [fileName: string]: Uint8Array } = {};
  for (const file of files) entries[file.fileName] = file.data;
  return {
    fileName: `${bookFileStem(plan.structure)}_plates.zip`,
    // A 3MF is a zip already, so a second pass saves nothing.
    data: zipSync(entries, { level: 0 }),
  };
}
