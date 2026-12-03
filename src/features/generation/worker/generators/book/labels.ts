import type { DisposalScope, Shape3D } from 'brepjs';
import { DEFAULT_TEXT_STYLE_DEFAULTS } from '@/shared/types/bin';
import type { TextFontFamily } from '@/shared/types/bin';
import type { TypeBlockPlan } from '@/shared/utils/typePlan';
import { buildTextSolid, getTypeMeasurer, planTextForHost } from '../textBuilder';
import type { TextHostOptions } from '../textBuilder';

/** The planner's host box. Text here is placed by its ink centre, so the box only has to be roomy. */
const PLAN_BOX_MM = 500;

export interface BookText {
  readonly text: string;
  readonly font: TextFontFamily;
  readonly fontSizeMm: number;
}

export interface BookTextPlacement extends BookText {
  /** Where the centre of the ink lands. */
  readonly centerX: number;
  readonly centerY: number;
  /** The prism covers this range, and passes `zHi` by the text builder's boolean epsilon. */
  readonly zLo: number;
  readonly zHi: number;
  /** Turns the text about its ink centre. −90 reads from the bottom up. */
  readonly angleDeg?: number;
}

function hostFor(text: BookText, depthMm: number): TextHostOptions {
  return {
    text: text.text,
    style: {
      ...DEFAULT_TEXT_STYLE_DEFAULTS,
      font: text.font,
      mode: 'engrave',
      depth: depthMm,
      margin: 0,
      sizeMode: 'fixed',
      fixedSize: text.fontSizeMm,
      minFontSize: text.fontSizeMm,
      maxFontSize: text.fontSizeMm,
    },
    availW: PLAN_BOX_MM,
    availD: PLAN_BOX_MM,
    allowWrap: false,
  };
}

/**
 * A missing font or a size the planner would not honour throws. These parts
 * exist to be read, so one that came out blank must not look like a success.
 */
function planOrThrow(host: TextHostOptions, text: BookText): TypeBlockPlan {
  const plan = planTextForHost(host);
  if (!plan) throw new Error(`book text "${text.text}": the ${text.font} font is not loaded`);
  if (plan.shrunk || plan.wrapped) {
    throw new Error(`book text "${text.text}": ${text.fontSizeMm} mm was not honoured`);
  }
  return plan;
}

/** Ink extent of the text as written, before any turn. */
export function measureBookText(text: BookText): {
  readonly widthMm: number;
  readonly heightMm: number;
} {
  const plan = planOrThrow(hostFor(text, 1), text);
  return { widthMm: plan.maxX - plan.minX, heightMm: plan.maxY - plan.minY };
}

/** Font size whose capitals stand `capHeightMm` tall. A font's size is its em, not its capitals. */
export function fontSizeForCapHeight(font: TextFontFamily, capHeightMm: number): number {
  const vertical = getTypeMeasurer().vertical(font);
  if (!vertical) throw new Error(`book text: the ${font} font is not loaded`);
  return capHeightMm / vertical.capHeight;
}

/** The text as an upright prism, registered on `scope`. Cut it from a host, or clip it into an inlay. */
export function buildTextPrism(scope: DisposalScope, placement: BookTextPlacement): Shape3D {
  const depth = placement.zHi - placement.zLo;
  const host = hostFor(placement, depth);
  const plan = planOrThrow(host, placement);
  const built = buildTextSolid(scope, {
    ...host,
    plan,
    centerX: placement.centerX - (plan.minX + plan.maxX) / 2,
    centerY: placement.centerY - (plan.minY + plan.maxY) / 2,
    topZ: placement.zHi,
    depth,
    hostThickness: depth,
    ...(placement.angleDeg !== undefined ? { angleDeg: placement.angleDeg } : {}),
  });
  if (!built) throw new Error(`book text "${placement.text}": no glyphs were built`);
  return built.solid;
}
