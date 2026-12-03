import type { Shape3D } from 'brepjs';

export type BookFitKitKind = 'mechanical' | 'color';

export interface BookFitKitOptions {
  readonly nozzleSizeMm?: number;
  /** The slicer's first and later layer heights. An inlay is three layers deep. */
  readonly firstLayerMm?: number;
  readonly layerMm?: number;
}

export interface BookFitBody {
  readonly name: string;
  /** One-based toolhead. */
  readonly toolhead: number;
  readonly solid: Shape3D;
}

/** Bodies that print as one piece. The caller owns the solids. */
export interface BookFitPiece {
  readonly name: string;
  readonly bodies: readonly BookFitBody[];
  /**
   * Toolheads in the order the first layer must print them, for a piece with
   * inlaid detail: the detail first, the body around it last.
   */
  readonly firstLayerOrder?: readonly number[];
}
