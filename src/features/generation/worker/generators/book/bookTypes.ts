import type { Shape3D } from 'brepjs';

export interface BookBody {
  readonly name: string;
  /** One-based toolhead. */
  readonly toolhead: number;
  readonly solid: Shape3D;
}

/** Bodies that print as one piece. The caller owns the solids. */
export interface BookPiece {
  readonly name: string;
  readonly bodies: readonly BookBody[];
  /**
   * Toolheads in the order the first layer must print them, for a piece with
   * inlaid detail: the detail first, the body around it last.
   */
  readonly firstLayerOrder?: readonly number[];
}
