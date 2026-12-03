import { describe, expect, it } from 'vitest';
import { BOOK_HINGE_AXIS_Z_MM } from '@/shared/constants/bookFit';
import { listBookBodies } from './bookBodies';
import { BOOK_FACE_TAG_BASE, splitBookMesh } from './bookMesh';
import type { BookPartMesh } from './bookMesh';
import { resolveBookPlan } from './bookPlan';
import { buildBookProxyMesh } from './bookProxy';
import { bookPartBounds } from './bookView';

/** Six times the volume a closed, outward-wound surface encloses. */
function signedVolume6(part: BookPartMesh): number {
  const { vertices: v, indices } = part;
  let sum = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3;
    const b = indices[i + 1] * 3;
    const c = indices[i + 2] * 3;
    sum +=
      v[a] * (v[b + 1] * v[c + 2] - v[b + 2] * v[c + 1]) -
      v[a + 1] * (v[b] * v[c + 2] - v[b + 2] * v[c]) +
      v[a + 2] * (v[b] * v[c + 1] - v[b + 1] * v[c]);
  }
  return sum;
}

describe('buildBookProxyMesh', () => {
  const plan = resolveBookPlan();
  const bodies = listBookBodies(plan.structure);
  const joined = buildBookProxyMesh(plan);
  const parts = splitBookMesh(joined, bodies.length) ?? [];

  it('tags a face group for each body, in body order', () => {
    expect(joined.faceGroups.map((group) => group.tag)).toEqual(
      bodies.map((_, index) => BOOK_FACE_TAG_BASE + index)
    );
    expect(parts).toHaveLength(bodies.length);
  });

  it('winds every body outward, with a unit normal on every vertex', () => {
    for (const part of parts) {
      expect(signedVolume6(part)).toBeGreaterThan(0);
      expect(part.normals).toHaveLength(part.vertices.length);
      for (let i = 0; i < part.normals.length; i += 3) {
        expect(Math.hypot(part.normals[i], part.normals[i + 1], part.normals[i + 2])).toBeCloseTo(
          1,
          6
        );
      }
    }
  });

  it('stands the base on the bed and lays the lid and the spine out from the lid’s hinge', () => {
    const bounds = Object.fromEntries(
      bodies.map((body, index) => [body.role, bookPartBounds(parts[index])])
    );
    expect(bounds.backCover.min[2]).toBeCloseTo(0, 6);
    expect(bounds.backCover.max[2]).toBeCloseTo(plan.coverThicknessMm, 6);
    expect(bounds.pageBlock.min[2]).toBeGreaterThanOrEqual(bounds.backCover.max[2] - 1e-6);
    // Each prints about the lid's hinge axis on x = 0: the lid one side, the spine the other.
    expect(bounds.frontCover.min[0]).toBeCloseTo(-BOOK_HINGE_AXIS_Z_MM, 4);
    expect(bounds.frontCover.max[0]).toBeCloseTo(plan.coverLeafMm, 4);
    expect(bounds.spine.max[0]).toBeCloseTo(0, 4);
    expect(bounds.spine.min[0]).toBeCloseTo(-plan.spineSpanMm, 4);
    expect(bounds.lidPanel.min[2]).toBeCloseTo(bounds.frontCover.max[2], 6);
  });

  it('follows the size of the book', () => {
    const larger = resolveBookPlan({ columns: 4, rows: 5, heightUnits: 6 });
    const largerParts = splitBookMesh(buildBookProxyMesh(larger), bodies.length) ?? [];
    const cover = bookPartBounds(parts[0]);
    const largerCover = bookPartBounds(largerParts[0]);
    expect(largerCover.max[0] - largerCover.min[0]).toBeGreaterThan(cover.max[0] - cover.min[0]);
    expect(largerCover.max[1] - largerCover.min[1]).toBeGreaterThan(cover.max[1] - cover.min[1]);
    const pages = bookPartBounds(parts[1]);
    const largerPages = bookPartBounds(largerParts[1]);
    expect(largerPages.max[2]).toBeGreaterThan(pages.max[2]);
  });
});
