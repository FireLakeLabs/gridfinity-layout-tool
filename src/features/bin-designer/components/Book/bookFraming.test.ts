import { describe, expect, it } from 'vitest';
import { Group, Object3D, Vector3 } from 'three';
import { listBookBodies } from '@/shared/utils/bookBodies';
import { applyBookMove, bookGroupMove } from '@/shared/utils/bookMoves';
import { resolveBookPlan } from '@/shared/utils/bookPlan';
import { planBookPlates } from '@/shared/utils/bookPlates';
import { DEFAULT_BOOK_STRUCTURE } from '@/shared/types/book';
import {
  BOOK_PREVIEW_COLORS,
  BOOK_RIGID_GROUPS,
  frameBookBounds,
  poseBookGroup,
  stepLidSwing,
} from './bookFraming';

describe('frameBookBounds', () => {
  it('aims at the middle of the box', () => {
    const framing = frameBookBounds({ min: [-80, -20, 0], max: [40, 60, 90] }, 45);
    expect(framing.center).toEqual([-20, 20, 45]);
  });

  it('stands far enough back that the box fills about two thirds of the view', () => {
    const { distance } = frameBookBounds({ min: [-50, -50, 0], max: [50, 50, 100] }, 45);
    const radius = Math.hypot(100, 100, 100) / 2;
    expect(distance * Math.sin((22.5 * Math.PI) / 180)).toBeCloseTo(radius / 0.65, 6);
  });

  it('stands further back for a narrower lens', () => {
    const bounds = { min: [-50, -50, 0], max: [50, 50, 100] } as const;
    expect(frameBookBounds(bounds, 20).distance).toBeGreaterThan(
      frameBookBounds(bounds, 45).distance
    );
  });

  it('keeps its distance from a box with no size', () => {
    expect(frameBookBounds({ min: [0, 0, 0], max: [0, 0, 0] }, 45).distance).toBeGreaterThan(20);
  });
});

describe('book preview groups and colours', () => {
  it('poses every group a body belongs to, and colours every body', () => {
    for (const body of listBookBodies(DEFAULT_BOOK_STRUCTURE)) {
      expect(BOOK_RIGID_GROUPS).toContain(body.group);
      expect(BOOK_PREVIEW_COLORS[body.role]).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
});

describe('stepLidSwing', () => {
  it('closes part of the gap each frame and never overshoots', () => {
    let shown = 0;
    for (let frame = 0; frame < 200 && shown !== 110; frame++) {
      const next = stepLidSwing(shown, 110, 1 / 60, false);
      expect(next).toBeGreaterThan(shown);
      expect(next).toBeLessThanOrEqual(110);
      shown = next;
    }
    expect(shown).toBe(110);
  });

  it('swings shut as well as open', () => {
    expect(stepLidSwing(110, 0, 1 / 60, false)).toBeLessThan(110);
  });

  it('takes the long first frame after an idle canvas as a short one', () => {
    expect(stepLidSwing(0, 110, 30, false)).toBe(stepLidSwing(0, 110, 1 / 30, false));
    expect(stepLidSwing(0, 110, 30, false)).toBeLessThan(55);
  });

  it('lands at once with motion reduced, and when it is all but there', () => {
    expect(stepLidSwing(0, 110, 1 / 60, true)).toBe(110);
    expect(stepLidSwing(109.8, 110, 1 / 60, false)).toBe(110);
  });
});

describe('poseBookGroup', () => {
  const plan = resolveBookPlan();
  const bed = { x: 270, y: 270 };
  const layout = planBookPlates(plan, bed);

  it('carries a point of the lid where the move says it goes', () => {
    const point = [12, -30, 7] as const;
    for (const view of [
      { pose: 'open', openDeg: 110 },
      { pose: 'exploded', openDeg: 40 },
      { pose: 'plate', openDeg: 0 },
    ] as const) {
      for (const rigid of BOOK_RIGID_GROUPS) {
        const move = bookGroupMove(plan, rigid, view, layout, bed);
        const group = new Group();
        group.matrixAutoUpdate = false;
        const marker = new Object3D();
        marker.position.set(...point);
        group.add(marker);
        poseBookGroup(group, move);
        group.updateMatrixWorld();

        const placed = marker.getWorldPosition(new Vector3());
        const expected = applyBookMove(move, point);
        expect(placed.x).toBeCloseTo(expected[0], 4);
        expect(placed.y).toBeCloseTo(expected[1], 4);
        expect(placed.z).toBeCloseTo(expected[2], 4);
      }
    }
  });

  it('flags the world matrix stale so a group already drawn moves', () => {
    const group = new Group();
    group.matrixAutoUpdate = false;
    group.updateMatrixWorld();
    expect(group.matrixWorldNeedsUpdate).toBe(false);
    poseBookGroup(group, bookGroupMove(plan, 'lid', { pose: 'open', openDeg: 90 }, layout, bed));
    expect(group.matrixWorldNeedsUpdate).toBe(true);
  });
});
