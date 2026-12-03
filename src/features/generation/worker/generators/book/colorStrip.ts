import { compound, cutAll, intersect, mirror, unwrap, withScope } from 'brepjs';
import type { Shape3D, ValidSolid } from 'brepjs';
import { bookInlayDepthMm } from '@/shared/constants/bookFit';
import { COPLANAR_MARGIN } from '../generatorConstants';
import type { BookFitBody, BookFitKitOptions, BookFitPiece } from './fitKitTypes';
import { buildTextPrism, fontSizeForCapHeight, measureBookText } from './labels';
import type { BookText } from './labels';
import { boxBetween } from './solids';

const M = COPLANAR_MARGIN;
const STRIP_WIDTH = 60;
const STRIP_THICKNESS = 2;
const STRIP_MARGIN = 3;
const STRIP_FONT: BookText['font'] = 'atkinson';
/** Each row reads its word and its own cap height, so a row names the result to report. */
const STRIP_TEXT_BLOCKS: readonly StripTextBlock[] = [
  { word: 'Book', font: 'atkinson', toolhead: 3, capHeights: [8, 6, 5, 4, 3] },
  { word: 'Bold', font: 'atkinson-bold', toolhead: 2, capHeights: [6, 5, 4, 3] },
];
const STRIP_LINE_WIDTHS: readonly number[] = [0.6, 0.8, 1.0, 1.2];
const STRIP_ROW_GAP = 2.5;
const STRIP_SECTION_GAP = 4;
const STRIP_COLUMN_PITCH = 12;
const STRIP_LINE_LABEL_CAP = 4;
const STRIP_LINE_LENGTH = 12;
const STRIP_SLOT_BLOCK_HEIGHT = 8;
const STRIP_REGISTER_WIDTH = 2;
const STRIP_COVER_TOOLHEAD = 1;
const STRIP_INK_TOOLHEADS = [2, 3, 4] as const;

interface StripTextBlock {
  readonly word: string;
  readonly font: BookText['font'];
  readonly toolhead: number;
  readonly capHeights: readonly number[];
}

interface StripRow {
  readonly text: BookText;
  readonly widthMm: number;
  readonly heightMm: number;
}

/**
 * Four bodies that fill one slab between them: a cover on toolhead 1 and three
 * inks set into its bed face, which the first layer prints before the cover. It is built the way it reads and mirrored last,
 * because the bed face is seen from below once the strip is lifted.
 */
export function buildColorStrip(options: BookFitKitOptions): BookFitPiece {
  const inlay = bookInlayDepthMm(options.firstLayerMm, options.layerMm);
  if (!(inlay > 0) || inlay >= STRIP_THICKNESS) {
    throw new Error(`book fit kit: an inlay ${inlay} mm deep does not fit the strip`);
  }
  const rows: readonly (StripRow & { readonly toolhead: number })[] = STRIP_TEXT_BLOCKS.flatMap(
    (block) =>
      block.capHeights.map((capMm) => {
        const text: BookText = {
          text: `${block.word} ${capMm}`,
          font: block.font,
          fontSizeMm: fontSizeForCapHeight(block.font, capMm),
        };
        return { text, toolhead: block.toolhead, ...measureBookText(text) };
      })
  );
  const lineLabels: readonly StripRow[] = STRIP_LINE_WIDTHS.map((widthMm) => {
    const text: BookText = {
      text: widthMm.toFixed(1),
      font: STRIP_FONT,
      fontSizeMm: fontSizeForCapHeight(STRIP_FONT, STRIP_LINE_LABEL_CAP),
    };
    return { text, ...measureBookText(text) };
  });

  const left = STRIP_MARGIN;
  const columnsRight = left + STRIP_LINE_WIDTHS.length * STRIP_COLUMN_PITCH;
  const registerX = STRIP_WIDTH - STRIP_MARGIN - STRIP_REGISTER_WIDTH;
  const textRight = registerX - STRIP_MARGIN;
  const widest = Math.max(...rows.map((row) => row.widthMm));
  if (left + widest > textRight || columnsRight > textRight) {
    throw new Error('book fit kit: the color strip is too narrow for its text');
  }
  const rowsHeight =
    rows.reduce((sum, row) => sum + row.heightMm, 0) + (rows.length - 1) * STRIP_ROW_GAP;
  const lineLabelHeight = Math.max(...lineLabels.map((label) => label.heightMm));
  const height =
    STRIP_MARGIN +
    rowsHeight +
    STRIP_SECTION_GAP +
    lineLabelHeight +
    STRIP_ROW_GAP +
    STRIP_LINE_LENGTH +
    STRIP_ROW_GAP +
    STRIP_SLOT_BLOCK_HEIGHT +
    STRIP_SECTION_GAP +
    STRIP_REGISTER_WIDTH +
    STRIP_MARGIN;

  return withScope((scope) => {
    const inks = new Map<number, Shape3D[]>(STRIP_INK_TOOLHEADS.map((t) => [t, []]));
    const pockets: Shape3D[] = [];
    const inkOf = (toolhead: number): Shape3D[] => {
      const list = inks.get(toolhead);
      if (!list) throw new Error(`book fit kit: toolhead ${toolhead} carries no ink`);
      return list;
    };
    const inkBox = (toolhead: number, x0: number, y0: number, x1: number, y1: number): void => {
      inkOf(toolhead).push(scope.register(boxBetween([x0, y0, 0], [x1, y1, inlay])));
    };
    const pocketBox = (x0: number, y0: number, x1: number, y1: number): void => {
      pockets.push(scope.register(boxBetween([x0, y0, -M], [x1, y1, inlay])));
    };
    const inlaidBox = (toolhead: number, x0: number, y0: number, x1: number, y1: number): void => {
      inkBox(toolhead, x0, y0, x1, y1);
      pocketBox(x0, y0, x1, y1);
    };
    // One prism through the whole inlay, clipped twice, so the ink and the
    // pocket it sits in are bounded by the same glyph walls.
    const inkClip = scope.register(boxBetween([-M, -M, 0], [STRIP_WIDTH + M, height + M, inlay]));
    const pocketClip = scope.register(
      boxBetween([-M, -M, -M / 2], [STRIP_WIDTH + M, height + M, inlay])
    );
    const inlaidText = (
      toolhead: number,
      row: StripRow,
      centerX: number,
      centerY: number
    ): void => {
      const prism = buildTextPrism(scope, {
        ...row.text,
        centerX,
        centerY,
        zLo: -M,
        zHi: inlay + M,
      });
      inkOf(toolhead).push(
        scope.register(unwrap(intersect(prism as ValidSolid, inkClip as ValidSolid)))
      );
      pockets.push(
        scope.register(unwrap(intersect(prism as ValidSolid, pocketClip as ValidSolid)))
      );
    };
    /** Three abutting inks along one bar. Misaligned toolheads show as steps where they meet. */
    const registerBar = (x0: number, y0: number, x1: number, y1: number): void => {
      const alongX = x1 - x0 > y1 - y0;
      const step = (alongX ? x1 - x0 : y1 - y0) / STRIP_INK_TOOLHEADS.length;
      STRIP_INK_TOOLHEADS.forEach((toolhead, i) => {
        if (alongX) inkBox(toolhead, x0 + i * step, y0, x0 + (i + 1) * step, y1);
        else inkBox(toolhead, x0, y0 + i * step, x1, y0 + (i + 1) * step);
      });
      pocketBox(x0, y0, x1, y1);
    };

    let y = height - STRIP_MARGIN;
    const rowsTop = y;
    for (const row of rows) {
      inlaidText(row.toolhead, row, left + row.widthMm / 2, y - row.heightMm / 2);
      y -= row.heightMm + STRIP_ROW_GAP;
    }
    registerBar(registerX, rowsTop - rowsHeight, registerX + STRIP_REGISTER_WIDTH, rowsTop);

    y -= STRIP_SECTION_GAP - STRIP_ROW_GAP;
    const columnX = (j: number): number => left + (j + 0.5) * STRIP_COLUMN_PITCH;
    lineLabels.forEach((label, j) => {
      inlaidText(4, label, columnX(j), y - lineLabelHeight / 2);
    });
    y -= lineLabelHeight + STRIP_ROW_GAP;

    STRIP_LINE_WIDTHS.forEach((widthMm, j) => {
      inlaidBox(4, columnX(j) - widthMm / 2, y - STRIP_LINE_LENGTH, columnX(j) + widthMm / 2, y);
    });
    y -= STRIP_LINE_LENGTH + STRIP_ROW_GAP;

    // The same widths as gaps: a block of ink with the cover showing through.
    let blockLeft = left;
    STRIP_LINE_WIDTHS.forEach((widthMm, j) => {
      inlaidBox(4, blockLeft, y - STRIP_SLOT_BLOCK_HEIGHT, columnX(j) - widthMm / 2, y);
      blockLeft = columnX(j) + widthMm / 2;
    });
    inlaidBox(4, blockLeft, y - STRIP_SLOT_BLOCK_HEIGHT, columnsRight, y);
    y -= STRIP_SLOT_BLOCK_HEIGHT + STRIP_SECTION_GAP;

    registerBar(left, y - STRIP_REGISTER_WIDTH, columnsRight, y);

    const slab = scope.register(boxBetween([0, 0, 0], [STRIP_WIDTH, height, STRIP_THICKNESS]));
    const cover = scope.register(unwrap(cutAll(slab as ValidSolid, pockets as ValidSolid[])));
    const seenFromBelow = (solid: Shape3D): Shape3D => mirror(solid, { normal: [1, 0, 0] });
    return {
      name: 'Color strip',
      bodies: [
        { name: 'Cover', toolhead: STRIP_COVER_TOOLHEAD, solid: seenFromBelow(cover) },
        ...STRIP_INK_TOOLHEADS.map((toolhead): BookFitBody => {
          const ink = scope.register(compound(inkOf(toolhead)));
          return { name: `Ink ${toolhead}`, toolhead, solid: seenFromBelow(ink) };
        }),
      ],
      firstLayerOrder: [...STRIP_INK_TOOLHEADS, STRIP_COVER_TOOLHEAD],
    };
  });
}
