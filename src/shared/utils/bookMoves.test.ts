import { describe, expect, it } from 'vitest';
import {
  BOOK_IDENTITY_MOVE,
  applyBookMove,
  bookGroupMove,
  bookPlateCentres,
  bookSpineTiltDeg,
  composeBookMoves,
  lidInBookMove,
  spineInBookMove,
} from './bookMoves';
import type { BookMove } from './bookMoves';
import { resolveBookPlan } from './bookPlan';
import { planBookPlates } from './bookPlates';

const BED = { x: 270, y: 270 };

function expectPoint(actual: readonly number[], expected: readonly number[]): void {
  for (const axis of [0, 1, 2]) expect(actual[axis]).toBeCloseTo(expected[axis], 9);
}

function determinant(move: BookMove): number {
  const [a, b, c, d, e, f, g, h, i] = move.r;
  return a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
}

describe('book moves', () => {
  const plan = resolveBookPlan();
  const { axisX, backAxisZ, frontAxisZ } = plan.hinge;
  const spineFace = plan.cover.xMin;

  it('stands the spine up where the plan says its printed points go', () => {
    const move = spineInBookMove(plan);
    // bookPlan.ts: a spine point at (x, y, z) prints at (z − frontAxisZ, −y, x − cover.xMin).
    const assembled = [spineFace + 1.5, 20, 17] as const;
    const printed = [assembled[2] - frontAxisZ, -assembled[1], assembled[0] - spineFace] as const;
    expectPoint(applyBookMove(move, printed), assembled);
    expect(determinant(move)).toBeCloseTo(1, 12);
  });

  it('turns the closed lid over onto the book', () => {
    const move = lidInBookMove(plan);
    // bookPlan.ts: a lid point at (x, y, z) prints at (x − axisX, −y, top − z).
    const assembled = [30, -12, plan.z.top - 1] as const;
    const printed = [assembled[0] - axisX, -assembled[1], plan.z.top - assembled[2]] as const;
    expectPoint(applyBookMove(move, printed), assembled);
    expect(determinant(move)).toBeCloseTo(1, 12);
  });

  it('swings the lid about its own hinge until it stands in line with the spine', () => {
    const outerFacePoint = [50, 7, 0] as const;
    expectPoint(applyBookMove(lidInBookMove(plan, 90), outerFacePoint), [
      spineFace,
      -7,
      frontAxisZ + 50,
    ]);
    const onAxis = [0, 3, plan.z.top - frontAxisZ] as const;
    for (const openDeg of [0, 45, 90]) {
      expectPoint(applyBookMove(lidInBookMove(plan, openDeg), onAxis), [axisX, -3, frontAxisZ]);
      expect(spineInBookMove(plan, openDeg)).toEqual(spineInBookMove(plan));
    }
    // Opening raises the fore-edge.
    const foreEdge = [plan.coverLeafMm, 0, 0] as const;
    expect(applyBookMove(lidInBookMove(plan, 30), foreEdge)[2]).toBeGreaterThan(plan.z.top);
  });

  it('leans the spine back with the lid past a quarter turn, flat at half a turn', () => {
    expect([45, 90, 135, 180].map(bookSpineTiltDeg)).toEqual([0, 0, 45, 90]);
    // Both outer faces come down onto the table the back cover lies on.
    const onSpineFace = [-10, 4, 0] as const;
    expectPoint(applyBookMove(spineInBookMove(plan, 180), onSpineFace), [
      axisX - plan.spineSpanMm + 10,
      -4,
      0,
    ]);
    const onLidFace = [50, 7, 0] as const;
    expectPoint(applyBookMove(lidInBookMove(plan, 180), onLidFace), [
      axisX - plan.spineSpanMm - 50,
      -7,
      0,
    ]);
    // The lid's hinge axis rides round the base's.
    const onAxis = [0, 3, plan.z.top - frontAxisZ] as const;
    expectPoint(applyBookMove(lidInBookMove(plan, 180), onAxis), [
      axisX - plan.spineSpanMm,
      -3,
      backAxisZ,
    ]);
    for (const openDeg of [0, 45, 110, 135, 180]) {
      expect(determinant(lidInBookMove(plan, openDeg))).toBeCloseTo(1, 12);
      expect(determinant(spineInBookMove(plan, openDeg))).toBeCloseTo(1, 12);
    }
  });

  it('composes in the order given', () => {
    const lift: BookMove = { r: BOOK_IDENTITY_MOVE.r, t: [0, 0, 10] };
    const both = composeBookMoves(spineInBookMove(plan), lift);
    const p = [4, 5, 6] as const;
    expectPoint(
      applyBookMove(both, p),
      applyBookMove(lift, applyBookMove(spineInBookMove(plan), p))
    );
  });

  it('leaves the base alone and seats the lid in every assembled view', () => {
    const layout = planBookPlates(plan, BED);
    for (const pose of ['closed', 'open', 'exploded'] as const) {
      expect(bookGroupMove(plan, 'base', { pose, openDeg: 100 }, layout, BED)).toEqual(
        BOOK_IDENTITY_MOVE
      );
    }
    const p = [10, 0, 0] as const;
    const closed = bookGroupMove(plan, 'lid', { pose: 'closed', openDeg: 100 }, layout, BED);
    expectPoint(applyBookMove(closed, p), applyBookMove(lidInBookMove(plan, 0), p));
    const open = bookGroupMove(plan, 'lid', { pose: 'open', openDeg: 100 }, layout, BED);
    expectPoint(applyBookMove(open, p), applyBookMove(lidInBookMove(plan, 100), p));
    const spine = bookGroupMove(plan, 'spine', { pose: 'open', openDeg: 100 }, layout, BED);
    expectPoint(applyBookMove(spine, p), applyBookMove(spineInBookMove(plan, 100), p));
  });

  it('draws the spine off the base and the lid off the spine in the apart view', () => {
    const layout = planBookPlates(plan, BED);
    const p = [10, 0, 0] as const;
    const apart = (group: 'spine' | 'lid', openDeg: number): readonly number[] =>
      applyBookMove(bookGroupMove(plan, group, { pose: 'exploded', openDeg }, layout, BED), p);
    const seatedSpine = applyBookMove(spineInBookMove(plan, 0), p);
    const seatedLid = applyBookMove(lidInBookMove(plan, 0), p);
    const gap = seatedSpine[0] - apart('spine', 0)[0];
    expect(gap).toBeGreaterThan(5);
    expectPoint(apart('spine', 0), [seatedSpine[0] - gap, seatedSpine[1], seatedSpine[2]]);
    // Upright, the lid lifts off the top of the spine; laid flat, it slides off its end.
    expectPoint(apart('lid', 0), [seatedLid[0] - gap, seatedLid[1], seatedLid[2] + gap]);
    const flatLid = applyBookMove(lidInBookMove(plan, 180), p);
    expectPoint(apart('lid', 180), [flatLid[0] - 2 * gap, flatLid[1], flatLid[2]]);
  });

  it('lays the pieces out as the plates are planned', () => {
    const layout = planBookPlates(plan, BED);
    const view = { pose: 'plate', openDeg: 0 } as const;
    expect(layout.plates).toHaveLength(1);
    for (const placement of layout.plates[0].placements) {
      expect(placement.quarterTurns).toBe(0);
      expectPoint(
        applyBookMove(bookGroupMove(plan, placement.piece, view, layout, BED), [1, 2, 3]),
        [placement.x + 1, placement.y + 2, 3]
      );
    }
  });

  it('shows two plates side by side and turns a turned piece', () => {
    const large = resolveBookPlan({ columns: 2, rows: 5, heightUnits: 3 });
    const bed = { x: 240, y: 160 };
    const layout = planBookPlates(large, bed);
    const centres = bookPlateCentres(layout, bed);
    expect(centres).toHaveLength(2);
    expect(centres[0]).toBeCloseTo(-centres[1], 9);
    expect(centres[1] - centres[0]).toBeGreaterThan(bed.x);
    const view = { pose: 'plate', openDeg: 0 } as const;
    const placement = layout.plates[1].placements[0];
    expect(placement.quarterTurns).toBe(1);
    // A quarter turn carries (x, y) to (−y, x).
    expectPoint(
      applyBookMove(bookGroupMove(large, placement.piece, view, layout, bed), [3, 5, 1]),
      [centres[1] + placement.x - 5, placement.y + 3, 1]
    );
  });
});
