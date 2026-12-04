/**
 * How much room a book takes in a view, and whether a mesh is the book a plan
 * describes.
 */

import type { BookBodyInfo, BookRigidGroup } from '@/shared/types/book';
import { listBookShellBodies } from './bookBodies';
import { splitBookMesh } from './bookMesh';
import type { BookPartMesh } from './bookMesh';
import { applyBookMove, bookGroupMove, bookPlateCentres } from './bookMoves';
import type { BookMove, BookView } from './bookMoves';
import type { BookPlan } from './bookPlan';
import { planBookPlates } from './bookPlates';
import { planFilledBookPlates } from './bookBinPlates';
import type { FilledBookPlates } from './bookBinPlates';
import type { BookBedSize } from './bookPlates';
import { buildBookProxyMesh } from './bookProxy';

type Vec3 = readonly [number, number, number];

export interface BookBounds {
  readonly min: Vec3;
  readonly max: Vec3;
}

/**
 * The exact bodies carry hinge knuckles the proxy's boxes leave out, none of
 * them reaching this far, while one step of any size moves a face by a
 * height unit or more.
 */
const BOOK_MESH_MATCH_TOLERANCE_MM = 3;

// Three's edge extraction welds and sorts triangles synchronously on the UI thread.
const BOOK_PREVIEW_EDGE_TRIANGLES = 10_000;

export function shouldOutlineBookMesh(parts: readonly BookPartMesh[]): boolean {
  return (
    parts.reduce((triangles, part) => triangles + part.indices.length / 3, 0) <=
    BOOK_PREVIEW_EDGE_TRIANGLES
  );
}

const partBounds = new WeakMap<BookPartMesh, BookBounds>();

export function bookPartBounds(part: BookPartMesh): BookBounds {
  const cached = partBounds.get(part);
  if (cached) return cached;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const { vertices } = part;
  for (let i = 0; i < vertices.length; i += 3) {
    for (let axis = 0; axis < 3; axis++) {
      const value = vertices[i + axis];
      if (value < min[axis]) min[axis] = value;
      if (value > max[axis]) max[axis] = value;
    }
  }
  const bounds: BookBounds = { min: [min[0], min[1], min[2]], max: [max[0], max[1], max[2]] };
  partBounds.set(part, bounds);
  return bounds;
}

/**
 * Whether `parts` are the bodies `reference` stands in for, each in its own
 * frame. A finished mesh can outlive the size it was built for by a frame or
 * two, and drawn under the new size's moves it would show a book that is
 * neither.
 */
export function bookPartsMatch(
  parts: readonly BookPartMesh[],
  reference: readonly BookPartMesh[]
): boolean {
  if (parts.length !== reference.length) return false;
  return parts.every((part, index) => {
    const a = bookPartBounds(part);
    const b = bookPartBounds(reference[index]);
    return [0, 1, 2].every(
      (axis) =>
        Math.abs(a.min[axis] - b.min[axis]) <= BOOK_MESH_MATCH_TOLERANCE_MM &&
        Math.abs(a.max[axis] - b.max[axis]) <= BOOK_MESH_MATCH_TOLERANCE_MM
    );
  });
}

/** The box around every body once each group is moved into the view. */
export function bookViewBounds(
  parts: readonly BookPartMesh[],
  bodies: readonly BookBodyInfo[],
  moveOf: (group: BookRigidGroup) => BookMove
): BookBounds {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  parts.forEach((part, index) => {
    const local = bookPartBounds(part);
    const move = moveOf(bodies[index].group);
    for (let corner = 0; corner < 8; corner++) {
      const placed = applyBookMove(move, [
        corner & 1 ? local.max[0] : local.min[0],
        corner & 2 ? local.max[1] : local.min[1],
        corner & 4 ? local.max[2] : local.min[2],
      ]);
      for (let axis = 0; axis < 3; axis++) {
        if (placed[axis] < min[axis]) min[axis] = placed[axis];
        if (placed[axis] > max[axis]) max[axis] = placed[axis];
      }
    }
  });
  return { min: [min[0], min[1], min[2]], max: [max[0], max[1], max[2]] };
}

export function bookPrintViewBounds(
  bounds: BookBounds,
  layout: FilledBookPlates,
  bed: BookBedSize,
  binHeight: number
): BookBounds {
  if (layout.bins.length === 0) return bounds;
  const [first] = bookPlateCentres(layout.view, bed);
  const halfSpan = bed.x / 2 - first;
  return {
    min: [Math.min(bounds.min[0], -halfSpan), Math.min(bounds.min[1], -bed.y / 2), 0],
    max: [
      Math.max(bounds.max[0], halfSpan),
      Math.max(bounds.max[1], bed.y / 2),
      Math.max(bounds.max[2], binHeight),
    ],
  };
}

/**
 * A box about the Z axis, standing on the floor, that holds `bounds`: the
 * shape the designer's camera presets and thumbnails frame.
 */
export function bookFramingBoxMm(bounds: BookBounds): {
  readonly width: number;
  readonly depth: number;
  readonly height: number;
} {
  return {
    width: 2 * Math.max(Math.abs(bounds.min[0]), Math.abs(bounds.max[0])),
    depth: 2 * Math.max(Math.abs(bounds.min[1]), Math.abs(bounds.max[1])),
    height: Math.max(bounds.max[2], 0),
  };
}

/** `bookFramingBoxMm` for a plan's book as `view` poses it, measured on its proxy boxes. */
export function bookViewFramingBoxMm(
  plan: BookPlan,
  view: BookView,
  bed: BookBedSize
): ReturnType<typeof bookFramingBoxMm> {
  const bodies = listBookShellBodies(plan.structure);
  const filled = view.pose === 'plate' ? planFilledBookPlates(plan, bed) : null;
  const layout = filled?.view ?? planBookPlates(plan, bed);
  const parts = splitBookMesh(buildBookProxyMesh(plan), bodies.length) ?? [];
  const bounds = bookViewBounds(parts, bodies, (group) =>
    bookGroupMove(plan, group, view, layout, bed)
  );
  return bookFramingBoxMm(
    filled ? bookPrintViewBounds(bounds, filled, bed, plan.z.binTop - plan.z.pocketFloor) : bounds
  );
}
