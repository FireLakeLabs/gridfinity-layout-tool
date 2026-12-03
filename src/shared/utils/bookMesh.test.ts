import { describe, expect, it } from 'vitest';
import { BOOK_HINGE_AXIS_Z_MM } from '@/shared/constants/bookFit';
import { listBookBodies } from './bookBodies';
import { BOOK_FACE_TAG_BASE, bookTriangleSoup, joinBookParts, splitBookMesh } from './bookMesh';
import type { BookPartMesh } from './bookMesh';
import { resolveBookPlan } from './bookPlan';
import { buildBookProxyMesh } from './bookProxy';

function triangle(x: number): BookPartMesh {
  return {
    vertices: new Float32Array([x, 0, 0, x + 1, 0, 0, x, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    indices: new Uint32Array([0, 1, 2]),
  };
}

function bounds(vertices: ArrayLike<number>): number[] {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < vertices.length; i++) {
    lo[i % 3] = Math.min(lo[i % 3], vertices[i]);
    hi[i % 3] = Math.max(hi[i % 3], vertices[i]);
  }
  return [...lo, ...hi];
}

describe('joinBookParts and splitBookMesh', () => {
  it('round-trips each body through one mesh', () => {
    const parts = [triangle(0), triangle(10), triangle(20)];
    const joined = joinBookParts(parts);
    expect(joined.indices).toEqual(new Uint32Array([0, 1, 2, 3, 4, 5, 6, 7, 8]));
    expect(joined.faceGroups).toEqual([
      { start: 0, count: 3, tag: BOOK_FACE_TAG_BASE },
      { start: 3, count: 3, tag: BOOK_FACE_TAG_BASE + 1 },
      { start: 6, count: 3, tag: BOOK_FACE_TAG_BASE + 2 },
    ]);
    const split = splitBookMesh(joined, 3);
    expect(split).not.toBeNull();
    split?.forEach((part, index) => {
      expect([...part.vertices]).toEqual([...parts[index].vertices]);
      expect([...part.normals]).toEqual([...parts[index].normals]);
      expect([...part.indices]).toEqual([0, 1, 2]);
    });
  });

  it('refuses a mesh that is not this book', () => {
    const joined = joinBookParts([triangle(0), triangle(10)]);
    expect(splitBookMesh(joined, 3)).toBeNull();
    expect(splitBookMesh({ ...joined, faceGroups: undefined }, 2)).toBeNull();
    expect(splitBookMesh({ ...joined, vertices: null }, 2)).toBeNull();
    // A bin's face groups carry feature tags, never a book's.
    const binTagged = joined.faceGroups.map((group, tag) => ({ ...group, tag }));
    expect(splitBookMesh({ ...joined, faceGroups: binTagged }, 2)).toBeNull();
  });
});

describe('bookTriangleSoup', () => {
  it('moves the triangles and keeps them wound the same way', () => {
    const { vertices, indices } = triangle(0);
    const soup = bookTriangleSoup(vertices, indices, {
      r: [0, -1, 0, 1, 0, 0, 0, 0, 1],
      t: [5, 0, 0],
    });
    expect([...soup.vertices]).toEqual([5, 0, 0, 5, 1, 0, 4, 0, 0]);
    for (let corner = 0; corner < 3; corner++) {
      expect(soup.normals[corner * 3]).toBeCloseTo(0, 12);
      expect(soup.normals[corner * 3 + 1]).toBeCloseTo(0, 12);
      expect(soup.normals[corner * 3 + 2]).toBe(1);
    }
  });

  it('drops a triangle two of whose corners would weld into one', () => {
    const vertices = new Float32Array([0, 0, 0, 1, 0, 0, 1, 0.0000001, 0, 0, 1, 0]);
    const soup = bookTriangleSoup(vertices, new Uint32Array([0, 1, 2, 0, 1, 3]));
    expect(soup.vertices).toHaveLength(9);
  });
});

describe('buildBookProxyMesh', () => {
  const plan = resolveBookPlan();
  const proxy = buildBookProxyMesh(plan);
  const parts = splitBookMesh(proxy, listBookBodies(plan.structure).length);

  it('holds one closed box set for each body, in body order', () => {
    expect(parts).toHaveLength(5);
    // 12 triangles a box: the page block is four walls and a floor.
    expect(parts?.map((part) => part.indices.length / 36)).toEqual([1, 5, 1, 1, 1]);
  });

  it('fills the plan’s extents in the frames the exact mesh uses', () => {
    if (!parts) throw new Error('no parts');
    const [backCover, pageBlock, frontCover, lidPanel, spine] = parts.map((p) =>
      bounds(p.vertices)
    );
    const { cover, z } = plan;
    const close = (actual: number[], expected: number[]): void => {
      actual.forEach((value, i) => expect(value).toBeCloseTo(expected[i], 4));
    };
    close(backCover, [cover.xMin, cover.yMin, 0, cover.xMax, cover.yMax, plan.coverThicknessMm]);
    close(pageBlock, [
      plan.pageBlock.xMin,
      plan.pageBlock.yMin,
      z.pocketFloor,
      plan.pageBlock.xMax,
      plan.pageBlock.yMax,
      z.wallTop,
    ]);
    close(frontCover, [
      -BOOK_HINGE_AXIS_Z_MM,
      -cover.yMax,
      0,
      plan.coverLeafMm,
      -cover.yMin,
      plan.coverThicknessMm,
    ]);
    close(spine, [-plan.spineSpanMm, -cover.yMax, 0, 0, -cover.yMin, plan.coverThicknessMm]);
    expect(lidPanel[2]).toBeCloseTo(plan.coverThicknessMm, 4);
    expect(lidPanel[5]).toBeCloseTo(plan.coverThicknessMm + z.wallTop - z.panelBottom, 4);
  });

  it('winds every box outward', () => {
    if (!parts) throw new Error('no parts');
    for (const part of parts) {
      const soup = bookTriangleSoup(part.vertices, part.indices);
      let volume = 0;
      for (let t = 0; t < soup.vertices.length; t += 9) {
        const [ax, ay, az, bx, by, bz, cx, cy, cz] = soup.vertices.subarray(t, t + 9);
        volume += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
      }
      expect(volume / 6).toBeGreaterThan(0);
    }
  });
});
