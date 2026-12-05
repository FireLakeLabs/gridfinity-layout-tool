import { useId } from 'react';
import { Button, Input, Select } from '@/design-system';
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
  BookFixedRole,
  BookStructure,
  BookTextRole,
  BookTextSetting,
} from '@/shared/types/book';
import { bookDecorationIndex, isBookOutline, listBookPaintBodies } from '@/shared/utils/bookBodies';
import type { BookInlayIssue } from '@/shared/utils/bookInlays';
import { BODY_LABELS, bookIssueMessage, bookRoleLabel } from '../BookJacketEditor/labels';
import { FieldLabel, Hint, StepperField } from '../../panel/shared';

interface BookStyleSettingsProps {
  readonly book: BookStructure;
  readonly updateBook: (partial: Partial<BookStructure>) => void;
  readonly issues: Readonly<Partial<Record<BookTextRole, BookInlayIssue>>>;
  readonly fontFailed: boolean;
  readonly openEditor: () => void;
  readonly orderConflict: boolean;
  readonly orderDetails?: string;
}

export function BookStyleSettings({
  book,
  updateBook,
  issues,
  fontFailed,
  openEditor,
  orderConflict,
  orderDetails,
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
            <Button variant="secondary" size="sm" onClick={openEditor}>
              {t('bookBox.jacket.editor')}
            </Button>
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
                      touchTarget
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
                      {bookIssueMessage(t, role, issue, book)}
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
            {listBookPaintBodies(book).map(({ role, toolhead }) => {
              const index = bookDecorationIndex(role);
              const name = t(bookRoleLabel(role, book));
              const label = index === null ? name : `${name} ${index + 1}`;
              return (
                <SettingsRow key={role} label={label}>
                  <Select
                    aria-label={t('bookBox.color.partToolhead', { part: label })}
                    options={options}
                    size="sm"
                    value={String(toolhead)}
                    colorSwatch={book.colors[toolhead]}
                    onValueChange={(value) => {
                      const tool = BOOK_TOOLHEADS.find((candidate) => String(candidate) === value);
                      if (!tool) return;
                      if (role === 'bands') updateBook({ jacket: { ...book.jacket, bands: tool } });
                      else if (index !== null)
                        updateBook({
                          jacket: {
                            ...book.jacket,
                            decorations: book.jacket.decorations.map((item, at) =>
                              index !== at
                                ? item
                                : item.kind === 'panel' && isBookOutline(role)
                                  ? { ...item, outlineToolhead: tool }
                                  : { ...item, toolhead: tool }
                            ),
                          },
                        });
                      else
                        updateBook({
                          toolheads: { ...book.toolheads, [role as BookFixedRole]: tool },
                        });
                    }}
                  />
                </SettingsRow>
              );
            })}
          </div>
          {orderConflict && (
            <p role="alert" className="mt-2 text-label text-warning">
              {t('bookBox.color.orderConflict')} {orderDetails} {t('bookBox.color.orderRepair')}
            </p>
          )}
        </PanelSection>
      </StickyGroupHeader>
    </>
  );
}
