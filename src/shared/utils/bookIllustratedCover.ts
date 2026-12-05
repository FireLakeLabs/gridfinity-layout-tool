import { BOOK_INLAY_MIN_CAP_HEIGHT_MM, BOOK_INLAY_MIN_LINE_MM } from '@/shared/constants/bookFit';
import { BOOK_TEXT_CAP_RANGE, bookSpineLabel } from '@/shared/types/book';
import type { BookStructure, BookToolhead } from '@/shared/types/book';
import type { BookArtRegion, BookDecoration, BookPanelDecoration } from '@/shared/types/bookJacket';
import { artBounds } from './bookArt';
import { bookTypeOptions } from './bookInlays';
import { planTypeBlock } from './typePlan';
import type { BookPlan } from './bookPlan';
import type { TypeMeasurer } from './typePlan';

export const BOOK_DISPLAY_FONT = 'lilita-one';
export const illustratedBookFitsSize = ({ columns, rows }: BookStructure) =>
  columns >= 2 && rows >= 3;

export function illustratedBookCover(
  plan: BookPlan,
  measurer: TypeMeasurer,
  options: {
    readonly coverColor: string;
    readonly title: string;
    readonly subtitle: string;
    readonly regions: BookArtRegion[];
    readonly darkTitle?: boolean;
    readonly artScale?: number;
  }
): Pick<BookStructure, 'colors' | 'toolheads' | 'text' | 'jacket'> {
  const { frontCover, spine } = plan.jacket.faces;
  const { structure } = plan;
  const font = BOOK_DISPLAY_FONT;
  const fontCap = measurer.vertical(font)?.capHeight ?? 1;
  const capFor = (text: string, width: number, height: number, preferred: number) => {
    const run = measurer.run(text, font);
    const inkWidth = run ? Math.max(run.advance, run.inkMaxX - run.inkMinX) : 0;
    const inkHeight = run ? run.inkMaxY - run.inkMinY : 0;
    const cap = Math.min(
      preferred,
      (width * fontCap) / inkWidth,
      (height * fontCap) / inkHeight,
      BOOK_TEXT_CAP_RANGE.max
    );
    return Math.max(BOOK_INLAY_MIN_CAP_HEIGHT_MM, Math.floor(cap * 10) / 10);
  };
  const label = 'GRIDFINITY';
  const title = options.title.trim();
  const subtitle = options.subtitle.trim();
  const spineTitle = bookSpineLabel({
    ...structure,
    text: { ...structure.text, spineText: { ...structure.text.spineText, text: title } },
  });
  const letter = (text: string, capHeightMm: number) => ({ text, capHeightMm, font }) as const;
  const onCover = (y: number) => ({ face: 'frontCover', x: 50, y, turn: 0 }) as const;
  const onSpine = (start: number, length: number) =>
    ({
      face: 'spine',
      x: 50,
      y: Math.min(100, (100 * start) / Math.max(1, spine.height - length)),
      turn: 90,
    }) as const;
  const spineType = (text: string, cap: number, width: number) => {
    const input = bookTypeOptions(plan, 'spineText', letter(text, cap), onSpine(0, 0), measurer);
    if (typeof input === 'string') return null;
    return planTypeBlock({ ...input.options, host: { width, depth: spine.width - 1 } }, measurer);
  };
  const inkLength = (type: ReturnType<typeof spineType>) => (type ? type.maxX - type.minX : 0);
  const headerLength = inkLength(spineType(label, 6, spine.height));
  const titleStart = 3 + headerLength + 4;
  const spineSpace = spine.height - titleStart - 3;
  let spineCap = capFor(spineTitle, spineSpace, spine.width - 1, 27);
  let spineRun = spineType(spineTitle, spineCap, spineSpace);
  while (spineTitle && (!spineRun || spineRun.shrunk) && spineCap > BOOK_INLAY_MIN_CAP_HEIGHT_MM) {
    spineCap = Math.max(BOOK_INLAY_MIN_CAP_HEIGHT_MM, Math.floor((spineCap - 0.5) * 10) / 10);
    spineRun = spineType(spineTitle, spineCap, spineSpace);
  }
  const textToolhead: BookToolhead = options.darkTitle ? 3 : 2;
  const panel: BookPanelDecoration = {
    ...onCover(96),
    kind: 'panel',
    toolhead: 2,
    outlineToolhead: 3,
    widthMm: frontCover.width * 0.85,
    heightMm: frontCover.height * 0.53,
    radiusMm: Math.min(frontCover.width * 0.105, 14),
    outlineMm: 3.2,
  };
  const { xMin, xMax, yMin, yMax } = artBounds(options.regions.flatMap(({ outer }) => outer));
  const artWidth = xMax - xMin;
  const artHeight = yMax - yMin;
  const artSize =
    (options.artScale ?? 0.87) *
    Math.min(
      (panel.widthMm - 2 * panel.outlineMm) / artWidth,
      (panel.heightMm - 2 * panel.outlineMm) / artHeight
    );
  const panelCenterY = panel.heightMm / 2 + ((frontCover.height - panel.heightMm) * panel.y) / 100;
  const artworkHeight = artSize * artHeight;
  const artworkY = (100 * (panelCenterY - artworkHeight / 2)) / (frontCover.height - artworkHeight);
  const keepoutInset = frontCover.keepouts.reduce(
    (inset, { xMin }) => Math.max(inset, frontCover.width - xMin + BOOK_INLAY_MIN_LINE_MM),
    0
  );
  const coverWidth = Math.min(frontCover.width * 0.92, frontCover.width - 2 * keepoutInset - 1);

  const decorations: BookDecoration[] = [
    panel,
    { ...onCover(artworkY), kind: 'art', toolhead: 3, sizeMm: artSize, regions: options.regions },
    {
      ...onCover(2),
      ...letter(label, capFor(label, coverWidth, 14, 13)),
      kind: 'text',
      toolhead: 3,
    },
    { ...onSpine(3, headerLength), ...letter(label, 6), kind: 'text', toolhead: 3 },
  ];
  return {
    colors: { ...structure.colors, 1: options.coverColor, 2: '#fffdf5', 3: '#161616' },
    toolheads: {
      ...structure.toolheads,
      backCover: 1,
      frontCover: 1,
      spine: 1,
      pageBlock: 2,
      lidPanel: 2,
      title: textToolhead,
      author: textToolhead,
      spineText: textToolhead,
    },
    text: {
      title: {
        ...letter(
          title,
          capFor(title, coverWidth, frontCover.height * (subtitle ? 0.19 : 0.25), 29)
        ),
        placement: onCover(subtitle ? 17 : 25),
      },
      author: {
        ...letter(subtitle, capFor(subtitle, coverWidth, frontCover.height * 0.1, 10)),
        placement: onCover(38),
      },
      spineText: {
        ...letter(title, spineCap),
        placement: onSpine(titleStart, inkLength(spineRun)),
      },
    },
    jacket: { bands: null, pageTexture: false, decorations },
  };
}
