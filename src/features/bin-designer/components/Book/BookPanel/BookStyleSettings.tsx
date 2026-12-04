import { useId } from 'react';
import { Input, Select } from '@/design-system';
import { useTranslation } from '@/i18n';
import { PanelSection } from '@/shared/components/PanelSection';
import { SettingsRow } from '@/shared/components/SettingsRow';
import { StickyGroupHeader } from '@/shared/components/StickyGroupHeader';
import { BOOK_INLAY_MIN_CAP_HEIGHT_MM, BOOK_INLAY_MIN_LINE_MM } from '@/shared/constants/bookFit';
import {
  BOOK_TEXT_CAP_RANGE,
  BOOK_TEXT_MAX_LENGTH,
  BOOK_TEXT_ROLES,
  BOOK_TOOLHEADS,
} from '@/shared/types/book';
import type {
  BookBodyRole,
  BookStructure,
  BookTextRole,
  BookTextSetting,
} from '@/shared/types/book';
import { listBookBodies } from '@/shared/utils/bookBodies';
import type { BookInlayIssue } from '@/shared/utils/bookInlays';
import { FieldLabel, Hint, StepperField } from '../../panel/shared';

const BODY_LABELS = {
  backCover: 'bookBox.part.backCover',
  pageBlock: 'bookBox.part.pageBlock',
  spine: 'bookBox.part.spine',
  frontCover: 'bookBox.part.frontCover',
  lidPanel: 'bookBox.part.lidPanel',
  title: 'bookBox.part.title',
  author: 'bookBox.part.author',
  spineText: 'bookBox.part.spineText',
} as const satisfies Record<BookBodyRole, string>;

const INLAY_MESSAGES = {
  capHeight: 'bookBox.inlay.tooSmall',
  glyphs: 'bookBox.inlay.unsupported',
  fit: 'bookBox.inlay.tooLong',
  stroke: 'bookBox.inlay.tooThin',
} as const satisfies Record<BookInlayIssue, string>;

interface BookStyleSettingsProps {
  readonly book: BookStructure;
  readonly updateBook: (partial: Partial<BookStructure>) => void;
  readonly issues: Readonly<Partial<Record<BookTextRole, BookInlayIssue>>>;
  readonly fontFailed: boolean;
  readonly orderConflict: boolean;
}

export function BookStyleSettings({
  book,
  updateBook,
  issues,
  fontFailed,
  orderConflict,
}: BookStyleSettingsProps) {
  const t = useTranslation();
  const id = useId();
  const options = BOOK_TOOLHEADS.map((tool) => ({
    id: String(tool),
    name: t('bookBox.color.toolhead', { tool }),
  }));
  const updateText = (role: BookTextRole, partial: Partial<BookTextSetting>) =>
    updateBook({ text: { ...book.text, [role]: { ...book.text[role], ...partial } } });

  return (
    <>
      <StickyGroupHeader title={t('bookBox.inlay.section')} expanded onExpandedChange={() => {}}>
        <PanelSection>
          <div className="space-y-3">
            <Hint>
              {t('bookBox.inlay.minimums', {
                cap: BOOK_INLAY_MIN_CAP_HEIGHT_MM,
                line: BOOK_INLAY_MIN_LINE_MM,
              })}
            </Hint>
            {BOOK_TEXT_ROLES.map((role) => {
              const field = book.text[role];
              const label = t(BODY_LABELS[role]);
              const issue = issues[role];
              const messageId = `${id}-${role}`;
              const setCapHeight = (capHeightMm: number) => updateText(role, { capHeightMm });
              return (
                <div key={role} className="space-y-1">
                  <FieldLabel>{label}</FieldLabel>
                  <Input
                    value={field.text}
                    maxLength={BOOK_TEXT_MAX_LENGTH}
                    onChange={(event) => updateText(role, { text: event.target.value })}
                    size="sm"
                    fullWidth
                    aria-label={label}
                    aria-describedby={issue ? messageId : undefined}
                    error={Boolean(issue)}
                  />
                  {field.text.trim() && (
                    <StepperField
                      label={t('bookBox.inlay.capHeight')}
                      unit="mm"
                      min={BOOK_TEXT_CAP_RANGE.min}
                      max={BOOK_TEXT_CAP_RANGE.max}
                      step={0.5}
                      inputDecimals={2}
                      size="sm"
                      fullWidth
                      value={field.capHeightMm}
                      onChange={setCapHeight}
                      onStep={(delta) => setCapHeight(field.capHeightMm + delta * 0.5)}
                      aria-label={t('bookBox.inlay.fieldCapHeight', { field: label })}
                    />
                  )}
                  {issue && (
                    <p id={messageId} className="text-label text-warning" role="alert">
                      {t(INLAY_MESSAGES[issue])}
                    </p>
                  )}
                </div>
              );
            })}
            {fontFailed && (
              <p className="text-label text-warning" role="alert">
                {t('bookBox.inlay.fontFailed')}
              </p>
            )}
          </div>
        </PanelSection>
      </StickyGroupHeader>

      <StickyGroupHeader title={t('bookBox.color.section')} expanded onExpandedChange={() => {}}>
        <PanelSection>
          <div className="grid grid-cols-4 gap-2">
            {BOOK_TOOLHEADS.map((tool) => (
              <label key={tool} className="space-y-1 text-label text-content-secondary">
                <span>{t('bookBox.color.toolhead', { tool })}</span>
                <Input
                  type="color"
                  size="sm"
                  fullWidth
                  className="h-full cursor-pointer px-1"
                  value={book.colors[tool]}
                  onChange={(event) =>
                    updateBook({ colors: { ...book.colors, [tool]: event.target.value } })
                  }
                />
              </label>
            ))}
          </div>
          <div className="mt-3 space-y-2">
            {listBookBodies(book).map(({ role, toolhead }) => (
              <SettingsRow key={role} label={t(BODY_LABELS[role])}>
                <Select
                  aria-label={t('bookBox.color.partToolhead', { part: t(BODY_LABELS[role]) })}
                  options={options}
                  size="sm"
                  value={String(toolhead)}
                  colorSwatch={book.colors[toolhead]}
                  onValueChange={(value) => {
                    const tool = BOOK_TOOLHEADS.find((candidate) => String(candidate) === value);
                    if (tool) updateBook({ toolheads: { ...book.toolheads, [role]: tool } });
                  }}
                />
              </SettingsRow>
            ))}
          </div>
          {orderConflict && (
            <p role="alert" className="mt-2 text-label text-warning">
              {t('bookBox.color.orderConflict')}
            </p>
          )}
        </PanelSection>
      </StickyGroupHeader>
    </>
  );
}
