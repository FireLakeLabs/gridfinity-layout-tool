/**
 * A book box for the designer: the mesh its preview draws, and the files a
 * format without bodies needs. The 3MF is not written here. It is built on the
 * main thread from the preview's own mesh (`export/bookExport.ts`).
 */

import { compound, exportSTEP, mesh, translate, unwrap } from 'brepjs';
import type { BookBedSize } from '@/shared/utils/bookPlates';
import type { Shape3D } from 'brepjs';
import { zipSync } from 'fflate';
import type { BookItemStructure } from '@/shared/types/book';
import { BOOK_PIECE_FILE_SUFFIX, BOOK_PIECE_IDS, bookFileStem } from '@/shared/utils/bookBodies';
import { bookPrintFootprints, resolveBookPlan } from '@/shared/utils/bookPlan';
import { BOOK_PLATE_GAP_MM } from '@/shared/utils/bookPlates';
import type { ExportFormat, MeshData } from '../../../bridge/types';
import { buildBaseplateSTL } from '../baseplateSTL';
import { checkCancelled } from '../generatorTypes';
import type { ProgressFn } from '../generatorTypes';
import { EXPORT_ANGULAR_TOLERANCE_RAD, EXPORT_TOLERANCE } from '../utils/tolerances';
import { buildBookBox, disposeBookBox, fuseBookPiece, meshBookBox } from './bookBox';

export function generateBook(
  structure: BookItemStructure,
  onProgress: ProgressFn,
  signal?: AbortSignal
): MeshData {
  onProgress('base', 0);
  checkCancelled(signal);
  const joined = meshBookBox(resolveBookPlan(structure));
  onProgress('base', 1);
  return {
    vertices: joined.vertices,
    normals: joined.normals,
    indices: joined.indices,
    // The preview derives each body's edges from its own triangles.
    edgeVertices: new Float32Array(0),
    triangleCount: joined.indices.length / 3,
    faceGroups: joined.faceGroups,
  };
}

/**
 * STL: a zip with one file for each printed piece, its bodies fused, in the
 * pose it prints in. STEP: the pieces side by side in one file, as an open
 * book lies.
 */
export async function exportBook(
  structure: BookItemStructure,
  format: ExportFormat,
  tolerance = EXPORT_TOLERANCE,
  angularTolerance = EXPORT_ANGULAR_TOLERANCE_RAD,
  bookBed?: BookBedSize
): Promise<{ data: ArrayBuffer; fileName: string }> {
  const plan = resolveBookPlan(structure);
  if (plan.structure.bins.length > 0) {
    const { exportFilledBook } = await import('./bookFilledExport');
    return exportFilledBook(plan, format, tolerance, angularTolerance, bookBed);
  }
  const stem = bookFileStem(plan.structure);
  // The inlays exactly replace the pocket volume, so the uncut shell is their union.
  const box = buildBookBox(plan, true);
  const fused: Shape3D[] = [];
  try {
    for (const id of BOOK_PIECE_IDS) fused.push(fuseBookPiece(box.pieces[id]));
    if (format === 'step') {
      const footprints = bookPrintFootprints(plan);
      let cursor = 0;
      BOOK_PIECE_IDS.forEach((id, index) => {
        const footprint = footprints[id];
        const placed = translate(fused[index], [cursor - footprint.xMin, 0, 0]);
        fused[index].delete();
        fused[index] = placed;
        cursor += footprint.xMax - footprint.xMin + BOOK_PLATE_GAP_MM;
      });
      const blob = unwrap(exportSTEP(compound(fused)));
      return { data: await blob.arrayBuffer(), fileName: `${stem}.step` };
    }
    const files: Record<string, Uint8Array> = {};
    BOOK_PIECE_IDS.forEach((id, index) => {
      const name = `${stem}_${BOOK_PIECE_FILE_SUFFIX[id]}`;
      const tessellated = mesh(fused[index], { tolerance, angularTolerance });
      files[`${name}.stl`] = new Uint8Array(buildBaseplateSTL(tessellated, name));
    });
    const zipped = zipSync(files, { level: 6 });
    return {
      data: zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength),
      fileName: `${stem}_stl.zip`,
    };
  } finally {
    for (const solid of fused) solid.delete();
    disposeBookBox(box);
  }
}
