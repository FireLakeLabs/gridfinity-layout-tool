import {
  BOOK_BIN_MAGNET_ID,
  BOOK_HINGE_PIN_DIAMETER_MM,
  BOOK_INLAY_MIN_CAP_HEIGHT_MM,
  BOOK_INLAY_MIN_LINE_MM,
} from '@/shared/constants/bookFit';
import { BOOK_TEXT_ROLES, bookSpineLabel } from '@/shared/types/book';
import { bookMagnetSize } from '@/shared/utils/bookSettings';
import {
  bookInlayFonts,
  bookTypeOptions,
  placeBookArt,
  planBookInlays,
} from '@/shared/utils/bookInlays';
import type { BookInlayIssue, BookInkRole } from '@/shared/utils/bookInlays';
import { bookFirstLayer, bookToolChangeHeight } from '@/shared/utils/bookFirstLayer';
import { planFilledBookPlates } from '@/shared/utils/bookBinPlates';
import { bookPrintFootprints, resolveBookPlan } from '@/shared/utils/bookPlan';
import { BOOK_PLATE_EDGE_MARGIN_MM } from '@/shared/utils/bookPlates';
import type { BookBedSize } from '@/shared/utils/bookPlates';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import { bookDecorationIndex } from '@/shared/utils/bookBodies';
import type { BookBodyRole } from '@/shared/types/book';
import { planTypeBlock } from '@/shared/utils/typePlan';
import { binCavityMm } from '../binInterior';
import { matchingBookBin } from '@/shared/utils/bookBinParams';
import { artBounds } from '@/shared/utils/bookArt';
import type { ResolvedBookDesign } from './design';
import type { CliIssue } from '../../core/result';

const warningMessages: Record<Extract<BookInlayIssue, string>, string> = {
  capHeight: 'Lettering is below the minimum printable cap height',
  glyphs: 'The font could not lay out the requested lettering',
  fit: 'The inlay does not fit the printable area on its face',
  stroke: 'Artwork lines or gaps are below the minimum printable width',
  topology: 'Artwork rings do not form printable regions',
  overlap: 'The inlay overlaps another inlay or leaves insufficient clearance',
  panelToolhead: 'Artwork or lettering inside a panel must use a different toolhead from the fill',
};

export async function inspectBook(book: ResolvedBookDesign, bed: BookBedSize) {
  const plan = resolveBookPlan(book.structure);
  const structure = plan.structure;
  const layout = planFilledBookPlates(plan, bed);
  const measurer = bookInlayFonts(structure).length
    ? await (await import('./kernel')).prepareBookKernel(structure)
    : null;
  const { issues, inlays } = planBookInlays(plan, measurer);
  const lettering = Object.entries(issues).flatMap(([role, issue]) => {
    if (!issue) return [];
    const index = bookDecorationIndex(role as BookBodyRole);
    const section =
      index !== null
        ? `jacket/decorations/${index}`
        : role === 'bands'
          ? 'jacket/bands'
          : `text/${role}`;
    const decoration = index === null ? undefined : structure.jacket.decorations[index];
    const textRole = BOOK_TEXT_ROLES.find((candidate) => candidate === role);
    const text = textRole
      ? structure.text[textRole]
      : decoration?.kind === 'text'
        ? decoration
        : undefined;
    const measured = (() => {
      if (issue !== 'fit') return undefined;
      if (text && measurer) {
        const field = role === 'spineText' ? { ...text, text: bookSpineLabel(structure) } : text;
        const input = bookTypeOptions(
          plan,
          role as BookInkRole,
          field,
          decoration?.kind === 'text'
            ? decoration
            : textRole
              ? structure.text[textRole].placement
              : undefined,
          measurer
        );
        if (typeof input === 'string') return undefined;
        const { options } = input;
        const constrained = planTypeBlock(options, measurer);
        // Measure at the authored size without host clipping. The shared planner decides fit.
        const type = planTypeBlock(
          {
            ...options,
            host: { width: 1_000_000, depth: 1_000_000 },
            allowWrap: false,
          },
          measurer
        );
        if (!type) return undefined;
        return {
          width: type.maxX - type.minX,
          height: type.maxY - type.minY,
          availableWidth: options.host.width,
          availableHeight: options.host.depth,
          layoutFits: constrained !== null && !constrained.shrunk,
          hasKeepouts: input.host.keepouts.length > 0,
        };
      }
      if (!decoration || decoration.kind === 'text') return undefined;
      const host = plan.jacket.faces[decoration.face];
      const { regions } = placeBookArt(decoration, host);
      const bounds = artBounds(regions.flatMap(({ outer }) => outer));
      return {
        width: bounds.xMax - bounds.xMin,
        height: bounds.yMax - bounds.yMin,
        availableWidth: host.width,
        availableHeight: host.height,
        layoutFits: true,
        hasKeepouts: host.keepouts.length > 0,
      };
    })();
    const field = text
      ? issue === 'glyphs' || typeof issue === 'object'
        ? 'text'
        : 'capHeightMm'
      : decoration?.kind === 'art'
        ? issue === 'topology'
          ? 'regions'
          : 'sizeMm'
        : decoration?.kind === 'panel'
          ? 'widthMm'
          : 'scale';
    const mm = (value: number) => value.toFixed(2);
    let message =
      typeof issue === 'string'
        ? warningMessages[issue]
        : `Glyph "${issue.glyph}" cannot print at this size. Increase cap height or choose an upright font with strokes at least ${BOOK_INLAY_MIN_LINE_MM} mm wide.`;
    if (issue === 'capHeight' && text) {
      message = `Cap height ${text.capHeightMm} mm is below the ${BOOK_INLAY_MIN_CAP_HEIGHT_MM} mm minimum by ${mm(BOOK_INLAY_MIN_CAP_HEIGHT_MM - text.capHeightMm)} mm.`;
    } else if (issue === 'fit' && measured) {
      const x = Math.max(0, measured.width - measured.availableWidth);
      const y = Math.max(0, measured.height - measured.availableHeight);
      const area = `${mm(measured.availableWidth)}x${mm(measured.availableHeight)} mm`;
      const subject = text ? `The lettering at ${text.capHeightMm} mm cap height` : 'The inlay';
      if (x || y) {
        message = `${subject} exceeds the ${area} print area by ${mm(x)} mm across and ${mm(y)} mm along the face. Reduce its size or shorten the text.`;
      } else if (!measured.layoutFits) {
        message = `${subject} cannot fit the ${area} lettering slot once the font's layout spacing is included. Reduce its cap height or choose a font with smaller spacing.`;
      } else {
        message = `${subject} extends outside the printable placement${measured.hasKeepouts ? ' or crosses a face keepout' : ''}. Move it inward or reduce its size.`;
      }
    }
    return [{ path: `${book.path}/${section}/${field}`, code: issue, message }];
  });
  const shellPlates = layout.shell.plates.map(({ placements, sizeMm }, index) => {
    const pieces = placements.map(({ piece }) => piece);
    const firstLayer = bookFirstLayer(structure, pieces, inlays);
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
    placements: placements.map(({ bin, x, y, quarterTurns }) => ({
      binId: bin.id,
      x,
      y,
      quarterTurns,
    })),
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
      pockets: {
        count: plan.binMagnets.centers.length,
        ...bookMagnetSize(BOOK_BIN_MAGNET_ID),
        boreDiameterMm: plan.binMagnets.boreDiameterMm,
        pocketDepthMm: plan.binMagnets.pocketDepthMm,
      },
    },
    printableFaces: Object.fromEntries(
      Object.entries(plan.jacket.faces).map(([face, { width, height, keepouts }]) => [
        face,
        { width, height, keepouts },
      ])
    ),
    letteringSlots: plan.textSlots,
    contents: {
      interiorHeightMm: plan.z.panelBottom - plan.z.pocketFloor,
      clearanceAboveTallestBinMm: structure.bins.length
        ? plan.z.panelBottom -
          plan.z.pocketFloor -
          Math.max(...structure.bins.map(({ height }) => height)) * GRIDFINITY_SPEC.HEIGHT_UNIT -
          GRIDFINITY_SPEC.LIP_HEIGHT
        : null,
      columns: structure.columns,
      rows: structure.rows,
      heightUnits: structure.heightUnits,
      pocketPitchMm: plan.cellMm,
      pocketColumns: structure.columns / plan.step,
      pocketRows: structure.rows / plan.step,
      bins: structure.bins.map((bin) => ({
        ...bin,
        insideMm: binCavityMm(matchingBookBin(plan, bin)),
      })),
    },
    warnings: [
      ...lettering,
      ...shellPlates
        .filter(({ firstLayer }) => firstLayer.conflict)
        .map(({ index, firstLayer }) => ({
          code: 'toolheadConflict',
          plate: index,
          path: `${book.path}/toolheads`,
          message: `First-layer order has a cycle: ${firstLayer.conflicts?.map(({ inkName, hostName, ink, host }) => `${inkName} (T${ink}) before ${hostName} (T${host})`).join(', ')}. Reassign one of these toolheads or put the conflicting pieces on separate plates.`,
        })),
    ],
    notes: shellPlates
      .filter(({ toolChangeHeightMm }) => toolChangeHeightMm > 0)
      .map(({ index, toolChangeHeightMm }) => ({
        code: 'toolChangeHeight',
        plate: index,
        toolChangeHeightMm,
        message: `Multiple toolheads print together up to ${toolChangeHeightMm.toFixed(2)} mm`,
      })),
  };
  return { plan, layout, report, lettering, inlays };
}

export function bedIssue(book: Awaited<ReturnType<typeof inspectBook>>): CliIssue | undefined {
  if (book.report.fits) return undefined;
  const { name, bedMm, pieces, plates } = book.report;
  const dimensions = ({ x, y }: BookBedSize) => `${x.toFixed(2)}x${y.toFixed(2)} mm`;
  const sizes = Object.entries(pieces)
    .map(([name, size]) => `${name} ${dimensions(size)}`)
    .join(', ');
  const planned = plates
    .map(({ index, sizeMm }) => `plate ${index}: ${dimensions(sizeMm)}`)
    .join(', ');
  return {
    path: '--bed',
    message: `${name} cannot fit the ${dimensions(bedMm)} bed with a ${BOOK_PLATE_EDGE_MARGIN_MM} mm margin per edge. Pieces: ${sizes}. The fallback layout needs ${plates.length} plates (${planned}); even separated, oversized pieces require a larger bed.`,
  };
}
