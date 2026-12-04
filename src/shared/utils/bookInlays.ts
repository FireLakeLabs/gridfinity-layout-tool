import { BOOK_INLAY_MIN_CAP_HEIGHT_MM, BOOK_INLAY_MIN_LINE_MM } from '@/shared/constants/bookFit';
import { DEFAULT_TEXT_STYLE_DEFAULTS } from '@/shared/types/bin';
import { BOOK_TEXT_ROLES } from '@/shared/types/book';
import type { BookTextRole } from '@/shared/types/book';
import type { BookPlan, BookTextSlot } from './bookPlan';
import { planTypeBlock } from './typePlan';
import type { TypeBlockPlan, TypeMeasurer } from './typePlan';

export const BOOK_INLAY_FONT = 'atkinson';

export type BookInlayIssue = 'capHeight' | 'glyphs' | 'fit' | 'stroke';

export interface BookInlay {
  readonly role: BookTextRole;
  readonly slot: BookTextSlot;
  readonly type: TypeBlockPlan;
}

export function planBookInlays(plan: BookPlan, measurer: TypeMeasurer) {
  const inlays: BookInlay[] = [];
  const issues: Partial<Record<BookTextRole, BookInlayIssue>> = {};
  const capHeight = measurer.vertical(BOOK_INLAY_FONT)?.capHeight;
  for (const role of BOOK_TEXT_ROLES) {
    const field = plan.structure.text[role];
    const text = field.text.trim();
    if (!text) continue;
    if (field.capHeightMm < BOOK_INLAY_MIN_CAP_HEIGHT_MM) {
      issues[role] = 'capHeight';
      continue;
    }
    if (!capHeight || !measurer.covers(text, BOOK_INLAY_FONT)) {
      issues[role] = 'glyphs';
      continue;
    }
    const fontSize = field.capHeightMm / capHeight;
    const slot = plan.textSlots[role];
    const type = planTypeBlock(
      {
        text,
        style: {
          ...DEFAULT_TEXT_STYLE_DEFAULTS,
          font: BOOK_INLAY_FONT,
          mode: 'engrave',
          sizeMode: 'fixed',
          fixedSize: fontSize,
          minFontSize: fontSize,
          maxFontSize: fontSize,
          lineScale: 1,
          margin: 0,
        },
        host: { width: slot.widthMm, depth: slot.heightMm },
        allowWrap: role !== 'spineText',
      },
      measurer
    );
    if (!type || type.shrunk) {
      issues[role] = 'fit';
      continue;
    }
    const tooThin = type.lines.some((line) =>
      line.glyphs.some(({ char }) => {
        if (!char.trim()) return false;
        const ink = measurer.run(char, type.font);
        if (!ink) return true;
        const width = Math.min(
          ink.inkMaxX - ink.inkMinX,
          ink.inkMaxY - ink.inkMinY,
          measurer.stem(char, type.font) ?? Infinity
        );
        return width * line.fontSize < BOOK_INLAY_MIN_LINE_MM;
      })
    );
    if (tooThin) {
      issues[role] = 'stroke';
      continue;
    }
    inlays.push({ role, slot, type });
  }
  return { inlays, issues };
}
