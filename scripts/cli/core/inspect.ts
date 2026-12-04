import { BOOK_HINGE_PIN_DIAMETER_MM } from '@/shared/constants/bookFit';
import { bookInlayFonts, planBookInlays } from '@/shared/utils/bookInlays';
import type { BookInlayIssue } from '@/shared/utils/bookInlays';
import { bookFirstLayer, bookToolChangeHeight } from '@/shared/utils/bookFirstLayer';
import { planFilledBookPlates } from '@/shared/utils/bookBinPlates';
import { bookPrintFootprints, resolveBookPlan } from '@/shared/utils/bookPlan';
import type { BookBedSize } from '@/shared/utils/bookPlates';
import { bookDecorationIndex } from '@/shared/utils/bookBodies';
import { bookMagnetSize } from '@/shared/utils/bookSettings';
import type { BookBodyRole } from '@/shared/types/book';
import type { ResolvedBookDesign } from './design';
import { UserError } from './result';

const warningMessages: Record<Extract<BookInlayIssue, string>, string> = {
  capHeight: 'Lettering is below the minimum printable cap height',
  glyphs: 'The font could not lay out the requested lettering',
  fit: 'The inlay does not fit the printable area on its face',
  stroke: 'Artwork lines or gaps are below the minimum printable width',
  topology: 'Artwork rings do not form printable regions',
  overlap: 'The inlay overlaps another inlay or leaves insufficient clearance',
};

export async function inspectBook(book: ResolvedBookDesign, bed: BookBedSize) {
  const plan = resolveBookPlan(book.structure);
  const structure = plan.structure;
  const layout = planFilledBookPlates(plan, bed);
  const measurer = bookInlayFonts(structure).length
    ? await (await import('./kernel')).prepareBookKernel(structure)
    : null;
  const { issues } = planBookInlays(plan, measurer);
  const lettering = Object.entries(issues).flatMap(([role, issue]) => {
    if (!issue) return [];
    const index = bookDecorationIndex(role as BookBodyRole);
    const section =
      index !== null
        ? `jacket/decorations/${index}`
        : role === 'bands'
          ? 'jacket/bands'
          : `text/${role}`;
    return [
      {
        path: `${book.path}/${section}`,
        code: issue,
        message:
          typeof issue === 'string'
            ? warningMessages[issue]
            : `Glyph "${issue.glyph}" cannot print at this size`,
      },
    ];
  });
  const shellPlates = layout.shell.plates.map(({ placements, sizeMm }, index) => {
    const pieces = placements.map(({ piece }) => piece);
    const firstLayer = bookFirstLayer(structure, pieces);
    return {
      index: index + 1,
      pieces,
      sizeMm,
      placements,
      firstLayer,
      toolChangeHeightMm: bookToolChangeHeight(plan, pieces),
    };
  });
  const binsPlates = layout.bins.map(({ placements, sizeMm }, index) => ({
    index: shellPlates.length + index + 1,
    sizeMm,
    binIds: placements.map(({ bin }) => bin.id),
    toolhead: placements[0]?.bin.toolhead,
  }));
  const report = {
    name: book.name,
    closedSizeMm: plan.closedSizeMm,
    bedMm: bed,
    fits: layout.view.fits,
    pieces: Object.fromEntries(
      Object.entries(bookPrintFootprints(plan)).map(([piece, r]) => [
        piece,
        { x: r.xMax - r.xMin, y: r.yMax - r.yMin },
      ])
    ),
    plates: [...shellPlates, ...binsPlates],
    pins: {
      count: 2,
      diameterMm: BOOK_HINGE_PIN_DIAMETER_MM,
      lengthMm: plan.hinge.pinLengthMm,
      cutLengthMm: Math.ceil(plan.hinge.pinLengthMm),
    },
    magnets: {
      closure: { count: 2 * plan.magnets.centers.length, ...plan.magnets.size },
      pockets: { count: plan.binMagnets.centers.length, ...bookMagnetSize('6x2') },
    },
    contents: {
      columns: structure.columns,
      rows: structure.rows,
      heightUnits: structure.heightUnits,
      pocketPitchMm: plan.cellMm,
      pocketColumns: structure.columns / plan.step,
      pocketRows: structure.rows / plan.step,
      bins: structure.bins,
    },
    warnings: [
      ...lettering,
      ...shellPlates
        .filter(({ firstLayer }) => firstLayer.conflict)
        .map(({ index }) => ({
          code: 'toolheadConflict',
          plate: index,
          path: `${book.path}/toolheads`,
          message: 'First-layer toolhead order has a cycle',
        })),
      ...shellPlates
        .filter(({ toolChangeHeightMm }) => toolChangeHeightMm > 0)
        .map(({ index, toolChangeHeightMm }) => ({
          code: 'toolChangeHeight',
          plate: index,
          toolChangeHeightMm,
          message: `Multiple toolheads print together up to ${toolChangeHeightMm.toFixed(2)} mm`,
        })),
    ],
  };
  return { plan, layout, report, lettering };
}

export function requireBed(book: Awaited<ReturnType<typeof inspectBook>>) {
  if (book.report.fits) return;
  const { name, bedMm } = book.report;
  throw new UserError([
    { path: '--bed', message: `${name} does not fit the ${bedMm.x}x${bedMm.y} mm bed` },
  ]);
}
