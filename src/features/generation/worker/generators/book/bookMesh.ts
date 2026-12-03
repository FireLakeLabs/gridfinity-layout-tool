import { getBounds, mesh } from 'brepjs';
import type { Shape3D } from 'brepjs';
import { bookTriangleSoup } from '@/shared/utils/bookMesh';
import type { BookPartMesh } from '@/shared/utils/bookMesh';
import type { ThreeMFPart, ThreeMFPiece } from '../../../export/threemfMultiPart';
import { EXPORT_ANGULAR_TOLERANCE_RAD, EXPORT_TOLERANCE } from '../utils/tolerances';
import type { BookBody, BookPiece } from './bookTypes';

const EXPORT_MESH = {
  tolerance: EXPORT_TOLERANCE,
  angularTolerance: EXPORT_ANGULAR_TOLERANCE_RAD,
} as const;

/** Triangle soup at the export tolerances. */
export function meshBookBody(body: BookBody): ThreeMFPart {
  const tessellated = mesh(body.solid, EXPORT_MESH);
  return {
    name: body.name,
    extruder: body.toolhead,
    ...bookTriangleSoup(tessellated.vertices, tessellated.triangles),
  };
}

/** An indexed mesh at the export tolerances, with the kernel's own normals. */
export function meshBookSolid(solid: Shape3D): BookPartMesh {
  const tessellated = mesh(solid, EXPORT_MESH);
  return {
    vertices: Float32Array.from(tessellated.vertices),
    normals: Float32Array.from(tessellated.normals),
    indices: Uint32Array.from(tessellated.triangles),
  };
}

export function meshBookPieces(pieces: readonly BookPiece[]): ThreeMFPiece[] {
  return pieces.map((piece) => ({ name: piece.name, parts: piece.bodies.map(meshBookBody) }));
}

export function disposeBookPieces(pieces: readonly BookPiece[]): void {
  for (const piece of pieces) for (const body of piece.bodies) body.solid.delete();
}

export interface BookExtent {
  readonly xMin: number;
  readonly xMax: number;
  readonly yMin: number;
  readonly yMax: number;
}

export function bookPieceExtent(piece: BookPiece): BookExtent {
  const all = piece.bodies.map((body) => getBounds(body.solid));
  return {
    xMin: Math.min(...all.map((b) => b.xMin)),
    xMax: Math.max(...all.map((b) => b.xMax)),
    yMin: Math.min(...all.map((b) => b.yMin)),
    yMax: Math.max(...all.map((b) => b.yMax)),
  };
}
