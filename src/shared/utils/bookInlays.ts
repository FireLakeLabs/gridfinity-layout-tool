import { BOOK_INLAY_MIN_CAP_HEIGHT_MM, BOOK_INLAY_MIN_LINE_MM } from '@/shared/constants/bookFit';
import { DEFAULT_TEXT_STYLE_DEFAULTS } from '@/shared/types/bin';
import { BOOK_TEXT_ROLES, bookSpineLabel } from '@/shared/types/book';
import type { BookBodyRole, BookStructure, BookTextRole } from '@/shared/types/book';
import type {
  BookArtPoint,
  BookArtRegion,
  BookDecoration,
  BookFace,
  BookLettering,
  BookPanelDecoration,
  BookPlacement,
} from '@/shared/types/bookJacket';
import {
  artBounds,
  artRegionsConflict,
  bookArtIssue,
  placedBookArtworkIssue,
  insideArtRing,
  rectRing,
} from './bookArt';
import {
  BOOK_INLAY_HOSTS,
  bookDecorationRole,
  bookInkToolhead,
  bookOutlineRole,
} from './bookBodies';
import { outlinesComeWithin } from './outlineSegments';
import type { JacketFacePlan } from './bookJacketPlan';
import type { BookPlan, BookRect } from './bookPlan';
import { planTypeBlock, planToPathData } from './typePlan';
import type { TypeBlockPlan, TypeMeasurer, TypePlanOptions } from './typePlan';

export const BOOK_INLAY_FONT = 'atkinson';
export type BookInlayIssue =
  | 'capHeight'
  | 'glyphs'
  | 'fit'
  | 'stroke'
  | 'topology'
  | 'overlap'
  | 'panelToolhead'
  | { readonly glyph: string };
export type BookInkRole = Exclude<
  BookBodyRole,
  'backCover' | 'frontCover' | 'spine' | 'pageBlock' | 'lidPanel'
>;

interface InkPlacement {
  readonly role: BookInkRole;
  readonly face: BookFace;
  /** Position on the jacket, with +Y toward the tail. */
  readonly center: BookArtPoint;
  readonly panelHost?: BookInkRole;
}

export interface BookTypeInlay extends InkPlacement {
  readonly kind: 'text';
  readonly text: string;
  readonly turn: 0 | 90;
  readonly type: TypeBlockPlan;
}

interface BookShapeInlay extends InkPlacement {
  readonly kind: 'shape';
  readonly regions: readonly BookArtRegion[];
  readonly panelOuter?: BookArtRegion;
}

export type BookInlay = BookTypeInlay | BookShapeInlay;

export function bookInlayFonts(book: BookStructure | null) {
  if (!book) return [];
  const text = [
    book.text.title,
    book.text.author,
    { ...book.text.spineText, text: bookSpineLabel(book) },
    ...book.jacket.decorations.filter((item) => item.kind === 'text'),
  ];
  return [
    ...new Set(text.filter((item) => item.text.trim()).map((item) => item.font ?? BOOK_INLAY_FONT)),
  ];
}

function centered(
  placement: BookPlacement,
  host: JacketFacePlan,
  width: number,
  height: number
): BookArtPoint {
  return {
    x: width / 2 + (host.width - width) * (placement.x / 100),
    y: height / 2 + (host.height - height) * (placement.y / 100),
  };
}

function turnPoint(p: BookArtPoint, turn: 0 | 90) {
  return turn ? { x: -p.y, y: p.x } : p;
}

function boundsAt(center: BookArtPoint, width: number, height: number): BookRect {
  return {
    xMin: center.x - width / 2,
    xMax: center.x + width / 2,
    yMin: center.y - height / 2,
    yMax: center.y + height / 2,
  };
}

function typeBounds(type: TypeBlockPlan) {
  return { width: type.maxX - type.minX, height: type.maxY - type.minY };
}

export function bookTypeOptions(
  plan: BookPlan,
  role: BookInkRole,
  field: BookLettering,
  placement: BookPlacement | undefined,
  measurer: TypeMeasurer
) {
  const text = field.text.trim();
  if (field.capHeightMm < BOOK_INLAY_MIN_CAP_HEIGHT_MM) return 'capHeight' as const;
  const font = field.font ?? BOOK_INLAY_FONT;
  const capHeight = measurer.vertical(font)?.capHeight;
  if (!capHeight || !measurer.covers(text, font)) return 'glyphs' as const;

  const legacy = placement ? undefined : plan.textSlots[role as BookTextRole];
  const face = placement?.face ?? BOOK_INLAY_HOSTS[role as BookTextRole];
  const host = plan.jacket.faces[face];
  const turn = placement?.turn ?? legacy?.angleDeg ?? 0;
  const fontSize = field.capHeightMm / capHeight;
  return {
    face,
    host,
    legacy,
    turn,
    options: {
      text,
      style: {
        ...DEFAULT_TEXT_STYLE_DEFAULTS,
        font,
        mode: 'engrave',
        sizeMode: 'fixed',
        fixedSize: fontSize,
        minFontSize: fontSize,
        maxFontSize: fontSize,
        lineScale: 1,
        margin: 0,
      },
      host: {
        width: legacy?.widthMm ?? (turn ? host.height : host.width),
        depth: legacy?.heightMm ?? (turn ? host.width : host.height),
      },
      allowWrap: !turn,
    } satisfies TypePlanOptions,
  };
}

function planText(
  plan: BookPlan,
  role: BookInkRole,
  field: BookLettering,
  placement: BookPlacement | undefined,
  measurer: TypeMeasurer
): BookTypeInlay | BookInlayIssue {
  const input = bookTypeOptions(plan, role, field, placement, measurer);
  if (typeof input === 'string') return input;
  const { face, host, legacy, turn, options } = input;
  const { text } = options;
  const type = planTypeBlock(options, measurer);
  if (!type || type.shrunk) return 'fit';
  for (const line of type.lines) {
    for (const { char } of line.glyphs) {
      if (!char.trim()) continue;
      const ink = measurer.run(char, type.font);
      if (!ink) return { glyph: char };
      // The series separator is a round dot. A scanline near its rim
      // measures a short chord even when the diameter prints cleanly.
      const width = Math.min(
        ink.inkMaxX - ink.inkMinX,
        ink.inkMaxY - ink.inkMinY,
        char === '·' ? Infinity : (measurer.stem(char, type.font) ?? Infinity)
      );
      if (width * line.fontSize < BOOK_INLAY_MIN_LINE_MM) return { glyph: char };
    }
  }
  const { width, height } = typeBounds(type);
  const center = placement
    ? centered(placement, host, turn ? height : width, turn ? width : height)
    : {
        x: ((legacy?.center.x ?? 0) - host.printOrigin.x) * host.sign,
        y: ((legacy?.center.y ?? 0) - host.printOrigin.y) * host.sign,
      };
  return { role, face, center, kind: 'text', text, turn, type };
}

function markRegions(
  item: Extract<BookDecoration, { kind: 'frame' | 'guards' | 'rule' }>,
  host: JacketFacePlan
): BookArtRegion[] {
  const scale = item.scale / 100;
  const endClearance =
    item.kind === 'rule'
      ? 0
      : host.keepouts.reduce(
          (margin, keepout) => Math.max(margin, host.width - keepout.xMin + 1.5),
          0
        );
  const safeWidth = host.width - 2 * endClearance;
  const width = (item.turn ? host.height : safeWidth) * scale;
  const height = (item.turn ? safeWidth : host.height) * scale;
  if (item.kind === 'rule') {
    return [{ outer: rectRing({ xMin: 0, yMin: 0, xMax: width, yMax: 1.2 }), holes: [] }];
  }
  const outer = rectRing({ xMin: 0, yMin: 0, xMax: width, yMax: height });
  if (item.kind === 'frame') {
    const stroke = 1.2;
    return [
      {
        outer,
        holes: [
          rectRing({ xMin: stroke, yMin: stroke, xMax: width - stroke, yMax: height - stroke }),
        ],
      },
    ];
  }
  const corner = Math.min(width, height) * 0.19;
  const stroke = Math.min(2, corner / 2);
  return outer.map(({ x, y }) => {
    const sx = x === 0 ? 1 : -1;
    const sy = y === 0 ? 1 : -1;
    return {
      outer: [
        { x, y },
        { x: x + sx * corner, y },
        { x: x + sx * corner, y: y + sy * stroke },
        { x: x + sx * stroke, y: y + sy * stroke },
        { x: x + sx * stroke, y: y + sy * corner },
        { x, y: y + sy * corner },
      ],
      holes: [],
    };
  });
}

function roundedRing(width: number, height: number, radius: number, inset: number): BookArtPoint[] {
  if (radius <= inset) {
    return rectRing({ xMin: inset, yMin: inset, xMax: width - inset, yMax: height - inset });
  }
  const quarterSteps = Math.max(2, Math.ceil(Math.PI / (4 * Math.acos(1 - 0.035 / radius))));
  const corners = [
    [width - radius, radius],
    [width - radius, height - radius],
    [radius, height - radius],
    [radius, radius],
  ];
  const points = corners.flatMap(([x, y], corner) =>
    Array.from({ length: quarterSteps + 1 }, (_, step) => {
      const angle = ((corner - 1 + step / quarterSteps) * Math.PI) / 2;
      return {
        x: x + (radius - inset) * Math.cos(angle),
        y: y + (radius - inset) * Math.sin(angle),
      };
    })
  );
  return points.filter(({ x, y }, i) => {
    const previous = points.at(i - 1);
    return previous === undefined || Math.hypot(x - previous.x, y - previous.y) > 1e-7;
  });
}

function panelRegions(item: BookPanelDecoration): BookArtRegion[] {
  const { widthMm: width, heightMm: height, radiusMm: radius, outlineMm: inset } = item;
  return [
    { outer: roundedRing(width, height, radius, 0), holes: [] },
    { outer: roundedRing(width, height, radius, inset), holes: [] },
  ];
}

export function placeBookArt(
  item: Exclude<BookDecoration, { kind: 'text' }>,
  host: JacketFacePlan
) {
  const source =
    item.kind === 'art'
      ? item.regions
      : item.kind === 'panel'
        ? panelRegions(item)
        : markRegions(item, host);
  const scale = item.kind === 'art' ? item.sizeMm : 1;
  const scaled = (ring: readonly BookArtPoint[]) =>
    ring.map((p) => turnPoint({ x: p.x * scale, y: p.y * scale }, item.turn));
  const { xMin, xMax, yMin, yMax } = artBounds(source.flatMap((region) => scaled(region.outer)));
  const center = centered(item, host, xMax - xMin, yMax - yMin);
  const shifted = (ring: readonly BookArtPoint[]) =>
    scaled(ring).map(({ x, y }) => ({
      x: center.x + x - (xMin + xMax) / 2,
      y: center.y + y - (yMin + yMax) / 2,
    }));
  return {
    center,
    regions: source.map(({ outer, holes }) => ({
      outer: shifted(outer),
      holes: holes.map(shifted),
    })),
  };
}

function planningRegions(inlay: BookInlay): readonly BookArtRegion[] {
  if (inlay.kind === 'shape') return inlay.regions;
  const { width, height } = typeBounds(inlay.type);
  const bounds = boundsAt(inlay.center, inlay.turn ? height : width, inlay.turn ? width : height);
  return [{ outer: rectRing(bounds), holes: [] }];
}

function insideFace(inlay: BookInlay, host: JacketFacePlan): boolean {
  const regions = planningRegions(inlay);
  const bounds = artBounds(regions.flatMap((region) => region.outer));
  const clearsMagnets = host.keepouts.every((keepout) =>
    regions.every(
      (region) =>
        !artRegionsConflict(region, { outer: rectRing(keepout), holes: [] }, BOOK_INLAY_MIN_LINE_MM)
    )
  );
  const tolerance = 1e-6;
  return (
    clearsMagnets &&
    bounds.xMin >= -tolerance &&
    bounds.yMin >= -tolerance &&
    bounds.xMax <= host.width + tolerance &&
    bounds.yMax <= host.height + tolerance
  );
}

export function planBookInlays(plan: BookPlan, measurer: TypeMeasurer | null) {
  const inlays: BookInlay[] = [];
  const issues: Partial<Record<BookInkRole, BookInlayIssue>> = {};
  const offer = (role: BookInkRole, candidate: BookInlay | BookInlayIssue) => {
    if (typeof candidate === 'string' || 'glyph' in candidate) issues[role] = candidate;
    else if (!insideFace(candidate, plan.jacket.faces[candidate.face])) issues[role] = 'fit';
    else inlays.push(candidate);
  };
  if (measurer) {
    for (const role of BOOK_TEXT_ROLES) {
      const setting = plan.structure.text[role];
      const field =
        role === 'spineText' ? { ...setting, text: bookSpineLabel(plan.structure) } : setting;
      if (field.text.trim()) offer(role, planText(plan, role, field, field.placement, measurer));
    }
  }
  // Resolve panel footprints before testing ordinary artwork and lettering against them.
  const panels: BookShapeInlay[] = [];
  plan.structure.jacket.decorations.forEach((item, index) => {
    if (item.kind !== 'panel') return;
    const role = bookDecorationRole(index);
    const { widthMm, heightMm, radiusMm, outlineMm } = item;
    const half = Math.min(widthMm, heightMm) / 2;
    if (radiusMm > half || half - outlineMm < BOOK_INLAY_MIN_LINE_MM / 2) {
      issues[role] = 'fit';
      return;
    }
    const {
      center,
      regions: [outer, fill],
    } = placeBookArt(item, plan.jacket.faces[item.face]);
    const outline = { outer: outer.outer, holes: [fill.outer] };
    const inner = {
      role,
      face: item.face,
      center,
      kind: 'shape',
      regions: [fill],
      panelOuter: outer,
    } as const;
    const rim = {
      ...inner,
      role: bookOutlineRole(index),
      regions: [outline],
      panelOuter: undefined,
    };
    if (!insideFace({ ...inner, regions: [outer] }, plan.jacket.faces[item.face])) {
      issues[role] = 'fit';
      return;
    }
    panels.push(inner);
    if (item.toolhead !== item.outlineToolhead) inlays.push(rim);
  });
  plan.structure.jacket.decorations.forEach((item, index) => {
    if (item.kind === 'panel') return;
    const role = bookDecorationRole(index);
    if (item.kind === 'text') {
      if (item.text.trim() && measurer) offer(role, planText(plan, role, item, item, measurer));
      return;
    }
    const { center, regions } = placeBookArt(item, plan.jacket.faces[item.face]);
    const issue =
      item.kind === 'art'
        ? placedBookArtworkIssue(item.regions, item.sizeMm)
        : bookArtIssue(regions);
    offer(role, issue ?? { role, face: item.face, kind: 'shape', regions, center });
  });
  if (plan.jacket.bands.length) {
    inlays.push({
      role: 'bands',
      face: 'spine',
      kind: 'shape',
      center: { x: 0, y: 0 },
      regions: plan.jacket.bands.map(({ ink }) => ({ outer: rectRing(ink), holes: [] })),
    });
  }
  const rims = inlays.filter(({ role }) => role.startsWith('outline:'));
  const decorations = inlays.filter(({ role }) => !role.startsWith('outline:'));
  for (const [index, panel] of panels.entries()) {
    const outside = panel.panelOuter ?? panel.regions[0];
    const inner = panel.regions[0].outer;
    for (const other of panels.slice(0, index)) {
      if (other.face !== panel.face) continue;
      if (
        artRegionsConflict(outside, other.panelOuter ?? other.regions[0], BOOK_INLAY_MIN_LINE_MM)
      ) {
        issues[other.role] = issues[panel.role] = 'overlap';
      }
    }
    for (const [i, ink] of decorations.entries()) {
      if (ink.face !== panel.face) continue;
      const regions = planningRegions(ink);
      if (!regions.some((region) => artRegionsConflict(outside, region, BOOK_INLAY_MIN_LINE_MM)))
        continue;
      if (
        regions.every(
          ({ outer }) =>
            insideArtRing(outer[0], inner) &&
            !outlinesComeWithin(outer, inner, BOOK_INLAY_MIN_LINE_MM)
        )
      ) {
        if (
          bookInkToolhead(plan.structure, ink.role) === bookInkToolhead(plan.structure, panel.role)
        ) {
          issues[ink.role] = 'panelToolhead';
        }
        decorations[i] = { ...ink, panelHost: panel.role };
      } else {
        issues[ink.role] = issues[panel.role] = 'overlap';
      }
    }
  }
  const occupied = decorations.map(planningRegions);
  for (const [i, inlay] of decorations.entries()) {
    for (let j = 0; j < i; j++) {
      const other = decorations[j];
      if (inlay.face !== other.face) continue;
      const a =
        inlay.role === 'bands'
          ? plan.jacket.bands.map(({ keepout }) => ({ outer: rectRing(keepout), holes: [] }))
          : occupied[i];
      if (
        a.some((region) =>
          occupied[j].some((against) => artRegionsConflict(region, against, BOOK_INLAY_MIN_LINE_MM))
        )
      ) {
        issues[other.role] = 'overlap';
        if (inlay.role !== 'bands') issues[inlay.role] = 'overlap';
      }
    }
  }
  return { inlays: [...panels, ...rims, ...decorations], issues };
}

export function bookTypeImage(inlay: BookTypeInlay, measurer: TypeMeasurer) {
  const { type, center, turn } = inlay;
  return {
    d: planToPathData(type, measurer),
    transform: `translate(${center.x} ${center.y}) rotate(${turn}) scale(1 -1) translate(${-(type.minX + type.maxX) / 2} ${-(type.minY + type.maxY) / 2})`,
  };
}
