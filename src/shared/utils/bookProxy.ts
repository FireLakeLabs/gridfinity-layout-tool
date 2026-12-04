/**
 * A book box in plain boxes, built on the main thread the moment a size
 * changes and shown until the worker's exact mesh replaces it. Same bodies,
 * same frames and same order as the exact mesh, so the preview poses both
 * alike.
 */

import { BOOK_HINGE_AXIS_Z_MM } from '@/shared/constants/bookFit';
import { BOOK_LID_PANEL_DEPTH_MM } from '@/shared/constants/bookShell';
import type { BookShellRole } from '@/shared/types/book';
import { listBookShellBodies, mergedBookShellRole } from './bookBodies';
import { joinBookParts } from './bookMesh';
import type { BookJoinedMesh, BookPartMesh } from './bookMesh';
import type { BookPlan } from './bookPlan';

type Corner = readonly [number, number, number];
type Box = readonly [Corner, Corner];

/** Each face: its normal, then four corners as picks of (min, max) per axis, wound outward. */
const FACES: readonly (readonly [Corner, readonly Corner[]])[] = [
  [
    [-1, 0, 0],
    [
      [0, 0, 0],
      [0, 0, 1],
      [0, 1, 1],
      [0, 1, 0],
    ],
  ],
  [
    [1, 0, 0],
    [
      [1, 0, 0],
      [1, 1, 0],
      [1, 1, 1],
      [1, 0, 1],
    ],
  ],
  [
    [0, -1, 0],
    [
      [0, 0, 0],
      [1, 0, 0],
      [1, 0, 1],
      [0, 0, 1],
    ],
  ],
  [
    [0, 1, 0],
    [
      [0, 1, 0],
      [0, 1, 1],
      [1, 1, 1],
      [1, 1, 0],
    ],
  ],
  [
    [0, 0, -1],
    [
      [0, 0, 0],
      [0, 1, 0],
      [1, 1, 0],
      [1, 0, 0],
    ],
  ],
  [
    [0, 0, 1],
    [
      [0, 0, 1],
      [1, 0, 1],
      [1, 1, 1],
      [0, 1, 1],
    ],
  ],
];

function boxesMesh(boxes: readonly Box[]): BookPartMesh {
  const vertices: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  for (const box of boxes) {
    for (const [normal, corners] of FACES) {
      const first = vertices.length / 3;
      for (const pick of corners) {
        vertices.push(box[pick[0]][0], box[pick[1]][1], box[pick[2]][2]);
        normals.push(normal[0], normal[1], normal[2]);
      }
      indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }
  }
  return {
    vertices: new Float32Array(vertices),
    normals: new Float32Array(normals),
    indices: new Uint32Array(indices),
  };
}

function proxyBoxes(plan: BookPlan): { readonly [R in BookShellRole]: readonly Box[] } {
  const { cover, pageBlock, interior, panel, z, coverThicknessMm: slab } = plan;
  const { axisX } = plan.hinge;
  // The lid's and the spine's frames mirror Y, so head and tail swap.
  const yLo = -cover.yMax;
  const yHi = -cover.yMin;
  // A cover's knuckles reach past its hinge axis to the spine's outer face.
  const flat = -BOOK_HINGE_AXIS_Z_MM;
  return {
    backCover: [
      [
        [cover.xMin, cover.yMin, 0],
        [cover.xMax, cover.yMax, slab],
      ],
    ],
    pageBlock: [
      [
        [pageBlock.xMin, pageBlock.yMin, z.pocketFloor],
        [interior.xMin, pageBlock.yMax, z.wallTop],
      ],
      [
        [interior.xMax, pageBlock.yMin, z.pocketFloor],
        [pageBlock.xMax, pageBlock.yMax, z.wallTop],
      ],
      [
        [interior.xMin, pageBlock.yMin, z.pocketFloor],
        [interior.xMax, interior.yMin, z.wallTop],
      ],
      [
        [interior.xMin, interior.yMax, z.pocketFloor],
        [interior.xMax, pageBlock.yMax, z.wallTop],
      ],
      [
        [interior.xMin, interior.yMin, z.pocketFloor],
        [interior.xMax, interior.yMax, z.gridTop],
      ],
      ...(plan.latch
        ? ([
            [
              [pageBlock.xMax, -plan.latch.spring.halfWidth, plan.latch.spring.points[0][1]],
              [plan.latch.xMax, plan.latch.spring.halfWidth, plan.latch.zMax],
            ],
          ] as const)
        : []),
    ],
    frontCover: [
      [
        [flat, yLo, 0],
        [plan.coverLeafMm, yHi, slab],
      ],
    ],
    lidPanel: [
      [
        [panel.xMin - axisX, -panel.yMax, slab],
        [panel.xMax - axisX, -panel.yMin, slab + BOOK_LID_PANEL_DEPTH_MM],
      ],
    ],
    // Axis to axis, so that it does not lie in a cover's box where the two meet.
    spine: [
      [
        [-plan.spineSpanMm, yLo, 0],
        [0, yHi, slab],
      ],
    ],
  };
}

export function buildBookProxyMesh(plan: BookPlan): BookJoinedMesh {
  const boxes = proxyBoxes(plan);
  return joinBookParts(
    listBookShellBodies(plan.structure).map(({ role }) =>
      boxesMesh(
        (Object.keys(boxes) as BookShellRole[])
          .filter((part) => mergedBookShellRole(part, plan.structure) === role)
          .flatMap((part) => boxes[part])
      )
    )
  );
}
