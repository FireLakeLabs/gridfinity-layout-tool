import { describe, expect, it } from 'vitest';
import {
  BOOK_IDENTITY_MOVE,
  applyBookMove,
  bookExplodeLiftMm,
  bookGroupMove,
  bookPlateCentres,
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
  const { axisX, axisZ } = plan.hinge;

  it('stands the spine up where the plan says its printed points go', () => {
    const move = spineInBookMove(plan);
    // bookPlan.ts: a spine point at (x, y, z) prints at (z − axisZ, −y, x − outerX).
    const assembled = [plan.spine.outerX + 1.5, 20, 17] as const;
    const printed = [
      assembled[2] - axisZ,
      -assembled[1],
      assembled[0] - plan.spine.outerX,
    ] as const;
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

  it('swings the lid about the hinge axis, in line with the spine at a quarter turn', () => {
    const outerFacePoint = [50, 7, 0] as const;
    expectPoint(applyBookMove(lidInBookMove(plan, 90), outerFacePoint), [
      plan.spine.outerX,
      -7,
      axisZ + 50,
    ]);
    // A point on the axis stays put at every angle.
    const onAxis = [0, 3, plan.z.top - axisZ] as const;
    for (const openDeg of [0, 45, 110, 180]) {
      expectPoint(applyBookMove(lidInBookMove(plan, openDeg), onAxis), [axisX, -3, axisZ]);
      expect(determinant(lidInBookMove(plan, openDeg))).toBeCloseTo(1, 12);
    }
    // Opening raises the fore-edge.
    const foreEdge = [plan.lidLeafMm, 0, 0] as const;
    expect(applyBookMove(lidInBookMove(plan, 30), foreEdge)[2]).toBeGreaterThan(plan.z.top);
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
  });

  it('lifts the lid and the spine together, clear of the walls', () => {
    const layout = planBookPlates(plan, BED);
    const view = { pose: 'exploded', openDeg: 90 } as const;
    const lift = bookExplodeLiftMm(plan);
    const spineFoot = [-plan.spineLeafMm, 0, 0] as const;
    const lifted = applyBookMove(bookGroupMove(plan, 'spine', view, layout, BED), spineFoot);
    expect(lifted[2]).toBeCloseTo(plan.spine.bottomZ + lift, 9);
    expect(lifted[2]).toBeGreaterThan(plan.z.wallTop);
    const p = [10, 0, 0] as const;
    const lid = applyBookMove(bookGroupMove(plan, 'lid', view, layout, BED), p);
    expect(lid[2] - applyBookMove(lidInBookMove(plan, 90), p)[2]).toBeCloseTo(lift, 9);
  });

  it('lays the groups out as the plates are planned', () => {
    const layout = planBookPlates(plan, BED);
    const view = { pose: 'plate', openDeg: 0 } as const;
    const [lidPlacement, basePlacement] = layout.plates[0].placements;
    expectPoint(applyBookMove(bookGroupMove(plan, 'base', view, layout, BED), [0, 0, 0]), [
      basePlacement.x,
      basePlacement.y,
      0,
    ]);
    for (const group of ['lid', 'spine'] as const) {
      expectPoint(applyBookMove(bookGroupMove(plan, group, view, layout, BED), [1, 2, 3]), [
        lidPlacement.x + 1,
        lidPlacement.y + 2,
        3,
      ]);
    }
  });

  it('shows two plates side by side and turns a turned piece', () => {
    const large = resolveBookPlan({ columns: 2, rows: 5, heightUnits: 3 });
    const bed = { x: 240, y: 150 };
    const layout = planBookPlates(large, bed);
    const centres = bookPlateCentres(layout, bed);
    expect(centres).toHaveLength(2);
    expect(centres[0]).toBeCloseTo(-centres[1], 9);
    expect(centres[1] - centres[0]).toBeGreaterThan(bed.x);
    const view = { pose: 'plate', openDeg: 0 } as const;
    const placement = layout.plates[1].placements[0];
    expect(placement.quarterTurns).toBe(1);
    // A quarter turn carries (x, y) to (−y, x).
    expectPoint(applyBookMove(bookGroupMove(large, 'base', view, layout, bed), [3, 5, 1]), [
      centres[1] + placement.x - 5,
      placement.y + 3,
      1,
    ]);
  });
});
