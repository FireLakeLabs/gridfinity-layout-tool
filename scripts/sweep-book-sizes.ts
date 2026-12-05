/**
 * Build the solids of every book box size and name each one the kernel leaves
 * open, non-manifold or invalid. Two cutters that meet tangent pass at most
 * sizes and fail at a few, which the handful of sizes in a test does not show.
 *
 *   pnpm exec tsx --tsconfig tsconfig.app.json scripts/sweep-book-sizes.ts [spine | <magnetId> | pockets-<columns>]...
 *
 * With no group it runs them all, one after another. The groups share nothing,
 * so a process each uses more cores. Run it from the repo root: the kernel's
 * WASM is read relative to the working directory.
 */

import { isValid, withScope } from 'brepjs';
import type { DisposalScope, Shape3D } from 'brepjs';
import { initOcctWasmKernel } from '@/features/generation/worker/generators/__kernel-tests__/kernelInit';
import {
  exportMeshStats,
  volumeMm3,
} from '@/features/generation/worker/generators/__kernel-tests__/solidProbes';
import { cutBookInlays } from '@/features/generation/worker/generators/book/bookInlaySolids';
import { cutSpineBandRelief } from '@/features/generation/worker/generators/book/bookTexture';
import type { BookFace, BookJacket } from '@/shared/types/bookJacket';
import type { BookInkRole } from '@/shared/utils/bookInlays';
import { planBookInlays } from '@/shared/utils/bookInlays';
import { buildBookBase } from '@/features/generation/worker/generators/book/bookBase';
import { buildBookLid, buildBookSpine } from '@/features/generation/worker/generators/book/bookLid';
import { BOOK_MAGNET_SIZES } from '@/shared/constants/bookFit';
import { BOOK_COLUMNS_RANGE, BOOK_HEIGHT_UNITS_RANGE, BOOK_ROWS_RANGE } from '@/shared/types/book';
import { DEFAULT_BOOK_STRUCTURE } from '@/shared/types/book';
import { loadTestFonts } from '@/test/loadTestFonts';
import { getTypeMeasurer } from '@/features/generation/worker/generators/textBuilder';
import { resolveBookPlan } from '@/shared/utils/bookPlan';

const SPINE_GROUP = 'spine';
const POCKET_GROUPS = steps(BOOK_COLUMNS_RANGE).map((columns) => `pockets-${columns}`);
const VOLUME_TOLERANCE = 1e-3;

const JACKET: BookJacket = {
  bands: 4,
  pageTexture: true,
  decorations: [
    { face: 'frontCover', x: 50, y: 50, turn: 0, kind: 'frame', scale: 100, toolhead: 4 },
    { face: 'backCover', x: 50, y: 50, turn: 0, kind: 'guards', scale: 100, toolhead: 4 },
    {
      face: 'backCover',
      x: 50,
      y: 50,
      turn: 90,
      kind: 'art',
      sizeMm: 14,
      toolhead: 3,
      regions: [
        {
          outer: [
            { x: 0, y: 0.5 },
            { x: 0.5, y: 0 },
            { x: 1, y: 0.5 },
            { x: 0.5, y: 1 },
          ],
          holes: [
            [
              { x: 0.3, y: 0.5 },
              { x: 0.5, y: 0.3 },
              { x: 0.7, y: 0.5 },
              { x: 0.5, y: 0.7 },
            ],
          ],
        },
      ],
    },
    { face: 'spine', x: 50, y: 20, turn: 0, kind: 'rule', scale: 70, toolhead: 3 },
  ],
};

const TEXT = {
  ...DEFAULT_BOOK_STRUCTURE.text,
  title: { text: 'T', capHeightMm: 7 },
  spineText: { text: 'L', font: 'atkinson-bold', capHeightMm: 6 },
} as const;

type Named = readonly [name: string, solid: Shape3D];

function steps(range: { readonly min: number; readonly max: number }): number[] {
  return Array.from({ length: range.max - range.min + 1 }, (_, index) => range.min + index);
}

function fault(solid: Shape3D): string | null {
  const stats = exportMeshStats(solid);
  const exact = volumeMm3(solid);
  const valid = isValid(solid);
  const closed =
    stats.boundaryEdges === 0 &&
    stats.nonManifoldEdges === 0 &&
    stats.misorientedEdges === 0 &&
    !stats.hasNonFinite;
  const sameVolume = Math.abs(stats.signedVolumeMm3 - exact) <= VOLUME_TOLERANCE * exact;
  if (closed && sameVolume && valid) return null;
  return (
    `open ${stats.boundaryEdges}, non-manifold ${stats.nonManifoldEdges}, ` +
    `flipped ${stats.misorientedEdges}, valid ${valid}, ` +
    `volume ${exact.toFixed(2)} against a mesh of ${stats.signedVolumeMm3.toFixed(2)}`
  );
}

class Sweep {
  solids = 0;
  bad = 0;

  run(label: string, build: (scope: DisposalScope) => readonly Named[]): void {
    try {
      withScope((scope) => {
        for (const [name, solid] of build(scope)) {
          this.solids++;
          const found = fault(solid);
          if (found === null) continue;
          this.bad++;
          process.stdout.write(`BAD ${name} ${label}: ${found}\n`);
        }
      });
    } catch (error) {
      this.bad++;
      process.stdout.write(`THROW ${label}: ${String(error)}\n`);
    }
  }
}

function decorated(
  scope: DisposalScope,
  plan: ReturnType<typeof resolveBookPlan>,
  face: BookFace,
  host: Shape3D
): Named[] {
  const { inlays, issues } = planBookInlays(plan, getTypeMeasurer());
  if (Object.keys(issues).length) throw new Error(JSON.stringify(issues));
  const inks = new Map<BookInkRole, Shape3D>();
  const solid = cutBookInlays(
    scope,
    plan,
    host,
    inlays.filter((inlay) => inlay.face === face),
    inks,
    new Set(inlays.map(({ role }) => role))
  );
  return [[face, solid], ...inks];
}

/** A spine's shape follows the rows and the height alone. */
function sweepSpines(sweep: Sweep): void {
  for (const rows of steps(BOOK_ROWS_RANGE)) {
    for (const heightUnits of steps(BOOK_HEIGHT_UNITS_RANGE)) {
      const plan = resolveBookPlan({ rows, heightUnits, jacket: JACKET, text: TEXT });
      sweep.run(`${rows} rows, ${heightUnits}U`, (scope) =>
        decorated(
          scope,
          plan,
          'spine',
          cutSpineBandRelief(scope, plan, buildBookSpine(scope, plan))
        )
      );
    }
  }
}

/**
 * Height only stretches the page block's walls, so each footprint is built at
 * one height, and the heights are spread over the footprints.
 */
function sweepCovers(sweep: Sweep, magnetId: string, snapLatch = false): void {
  const heights = steps(BOOK_HEIGHT_UNITS_RANGE);
  for (const columns of steps(BOOK_COLUMNS_RANGE)) {
    for (const rows of steps(BOOK_ROWS_RANGE)) {
      const heightUnits = heights[(columns + rows) % heights.length];
      const plan = resolveBookPlan({
        columns,
        rows,
        heightUnits,
        magnetId,
        snapLatch,
        jacket: JACKET,
        text: TEXT,
      });
      sweep.run(`${columns}x${rows}x${heightUnits}U, ${magnetId} magnets`, (scope) => {
        const lid = buildBookLid(scope, plan);
        const base = buildBookBase(scope, plan);
        return [
          ...decorated(scope, plan, 'frontCover', lid.cover),
          ['lid panel', lid.panel],
          ...decorated(scope, plan, 'backCover', base.cover),
          ['page block', base.pageBlock],
        ];
      });
    }
  }
}

function sweepPockets(sweep: Sweep, columns: number): void {
  for (const rows of steps(BOOK_ROWS_RANGE)) {
    for (const [halfPockets, binMagnets] of [
      [false, true],
      [true, false],
      [true, true],
    ]) {
      const plan = resolveBookPlan({ columns, rows, halfPockets, binMagnets, jacket: JACKET });
      sweep.run(
        `${columns}x${rows}, half pockets ${halfPockets}, bin magnets ${binMagnets}`,
        (scope) => {
          const base = buildBookBase(scope, plan);
          return [
            ...decorated(scope, plan, 'backCover', base.cover),
            ['page block', base.pageBlock],
          ];
        }
      );
    }
  }
}

async function main(): Promise<void> {
  const magnetIds = BOOK_MAGNET_SIZES.map((magnet) => magnet.id);
  const known = [
    SPINE_GROUP,
    ...magnetIds,
    ...magnetIds.map((id) => `latch-${id}`),
    ...POCKET_GROUPS,
  ];
  const asked = process.argv.slice(2);
  const unknown = asked.filter((group) => !known.includes(group));
  if (unknown.length > 0) {
    throw new Error(`No such group: ${unknown.join(', ')}. Choose from ${known.join(', ')}.`);
  }
  const groups = asked.length > 0 ? asked : known;
  await initOcctWasmKernel();
  await loadTestFonts(['atkinson', 'atkinson-bold']);
  let bad = 0;
  for (const group of groups) {
    const sweep = new Sweep();
    if (group === SPINE_GROUP) sweepSpines(sweep);
    else if (group.startsWith('pockets-'))
      sweepPockets(sweep, Number(group.slice('pockets-'.length)));
    else if (group.startsWith('latch-')) sweepCovers(sweep, group.slice(6), true);
    else sweepCovers(sweep, group);
    bad += sweep.bad;
    process.stdout.write(`${group}: ${sweep.solids} solids, ${sweep.bad} bad\n`);
  }
  if (bad > 0) process.exitCode = 1;
}

await main();
