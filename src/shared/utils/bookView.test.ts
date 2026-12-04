import { describe, expect, it } from 'vitest';
import { listBookBodies } from './bookBodies';
import { splitBookMesh } from './bookMesh';
import type { BookPartMesh } from './bookMesh';
import { bookGroupMove } from './bookMoves';
import type { BookView } from './bookMoves';
import { resolveBookPlan } from './bookPlan';
import type { BookPlan } from './bookPlan';
import { planBookPlates } from './bookPlates';
import { buildBookProxyMesh } from './bookProxy';
import {
  bookFramingBoxMm,
  bookPartBounds,
  bookPartsMatch,
  bookViewBounds,
  bookViewFramingBoxMm,
} from './bookView';
import type { BookBounds } from './bookView';

const BED = { x: 270, y: 270 };

function proxyParts(plan: BookPlan): BookPartMesh[] {
  const parts = splitBookMesh(buildBookProxyMesh(plan), listBookBodies(plan.structure).length);
  if (!parts) throw new Error('The proxy does not hold its bodies');
  return parts;
}

function viewBounds(plan: BookPlan, view: BookView): BookBounds {
  const layout = planBookPlates(plan, BED);
  return bookViewBounds(proxyParts(plan), listBookBodies(plan.structure), (group) =>
    bookGroupMove(plan, group, view, layout, BED)
  );
}

describe('book view bounds', () => {
  const plan = resolveBookPlan();

  it('measures a body in the frame it is built in', () => {
    const [backCover] = proxyParts(plan);
    const bounds = bookPartBounds(backCover);
    expect(bounds.min[0]).toBeCloseTo(plan.cover.xMin, 5);
    expect(bounds.max[1]).toBeCloseTo(plan.cover.yMax, 5);
    expect(bounds.min[2]).toBeCloseTo(0, 5);
    expect(bounds.max[2]).toBeCloseTo(plan.coverThicknessMm, 5);
  });

  it('is the closed size when the book is closed', () => {
    const { min, max } = viewBounds(plan, { pose: 'closed', openDeg: 0 });
    expect(max[0] - min[0]).toBeCloseTo(plan.closedSizeMm.x, 4);
    expect(max[1] - min[1]).toBeCloseTo(plan.closedSizeMm.y, 4);
    expect(max[2] - min[2]).toBeCloseTo(plan.closedSizeMm.z, 4);
    expect(min[2]).toBeCloseTo(0, 5);
  });

  it('grows up and back past the spine as the lid opens', () => {
    const closed = viewBounds(plan, { pose: 'closed', openDeg: 0 });
    const open = viewBounds(plan, { pose: 'open', openDeg: 110 });
    expect(open.max[2]).toBeGreaterThan(closed.max[2] + 40);
    expect(open.min[0]).toBeLessThan(closed.min[0] - 20);
    expect(open.max[0]).toBeCloseTo(closed.max[0], 4);
  });

  it('lies flat on the bed in the plate view', () => {
    const { min, max } = viewBounds(plan, { pose: 'plate', openDeg: 0 });
    const [plate] = planBookPlates(plan, BED).plates;
    expect(min[2]).toBeCloseTo(0, 5);
    expect(max[0] - min[0]).toBeCloseTo(plate.sizeMm.x, 4);
    expect(max[1] - min[1]).toBeCloseTo(plate.sizeMm.y, 4);
    expect(min[0] + max[0]).toBeCloseTo(0, 4);
  });

  it('frames an off-centre view with a box about the Z axis', () => {
    const box = bookFramingBoxMm({ min: [-80, -10, 2], max: [50, 30, 90] });
    expect(box).toEqual({ width: 160, depth: 60, height: 90 });
  });
});

describe('bookViewFramingBoxMm', () => {
  it('includes the bin plates in the camera presets', () => {
    const plan = resolveBookPlan({
      bins: [
        { id: 'one', width: 1, depth: 1, height: 4, x: 0, y: 0, toolhead: 2, label: '' },
        { id: 'two', width: 1, depth: 1, height: 4, x: 1, y: 0, toolhead: 4, label: '' },
      ],
    });
    const framed = bookViewFramingBoxMm(plan, { pose: 'plate', openDeg: 0 }, BED);
    expect(framed.width).toBeGreaterThanOrEqual(BED.x * 3);
    expect(framed.depth).toBeGreaterThanOrEqual(BED.y);
  });

  const plan = resolveBookPlan();

  it('frames the closed book on its closed size', () => {
    const framing = bookViewFramingBoxMm(plan, { pose: 'closed', openDeg: 0 }, BED);
    expect(framing.height).toBeCloseTo(plan.closedSizeMm.z, 4);
    expect(framing.depth).toBeCloseTo(plan.closedSizeMm.y, 4);
    expect(framing.width).toBeGreaterThanOrEqual(plan.closedSizeMm.x);
  });

  it('makes room for the open lid', () => {
    const closed = bookViewFramingBoxMm(plan, { pose: 'closed', openDeg: 0 }, BED);
    const open = bookViewFramingBoxMm(plan, { pose: 'open', openDeg: 110 }, BED);
    expect(open.height).toBeGreaterThan(closed.height + 40);
    expect(open.width).toBeGreaterThan(closed.width);
  });
});

describe('bookPartsMatch', () => {
  const plan = resolveBookPlan();
  const reference = proxyParts(plan);

  it('accepts bodies that differ by less than a hinge knuckle', () => {
    const nudged = reference.map((part) => ({
      ...part,
      vertices: part.vertices.map((value, i) => (i === 0 ? value - 2.4 : value)),
    }));
    expect(bookPartsMatch(nudged, reference)).toBe(true);
  });

  it('rejects the bodies of a book one step away in any size', () => {
    for (const other of [
      { columns: 3, rows: 3, heightUnits: 4 },
      { columns: 2, rows: 4, heightUnits: 4 },
      { columns: 2, rows: 3, heightUnits: 5 },
    ]) {
      expect(bookPartsMatch(proxyParts(resolveBookPlan(other)), reference)).toBe(false);
    }
  });

  it('rejects a mesh with a body missing', () => {
    expect(bookPartsMatch(reference.slice(1), reference)).toBe(false);
  });
});
