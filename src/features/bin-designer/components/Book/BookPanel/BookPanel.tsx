import { Suspense, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useLayoutStore } from '@/core/store/layout';
import { AlertTriangleIcon, Button, Checkbox, SegmentedControl } from '@/design-system';
import type { SegmentedControlOption } from '@/design-system';
import { useTranslation } from '@/i18n';
import { useLayoutPrintBed } from '@/features/bin-designer/hooks/useLayoutPrintBed';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useBookViewStore } from '@/features/bin-designer/store/bookView';
import { PanelSection } from '@/shared/components/PanelSection';
import { PrintBedInput } from '@/shared/components/PrintBedInput';
import { PrinterPresetSelect } from '@/shared/components/PrinterPresetSelect';
import { SettingsRow } from '@/shared/components/SettingsRow';
import { StickyGroupHeader } from '@/shared/components/StickyGroupHeader';
import {
  BOOK_FIT_KEYS,
  BOOK_FIT_RANGES,
  BOOK_MAGNET_SIZES,
  DEFAULT_BOOK_FIT_PROFILE,
} from '@/shared/constants/bookFit';
import { BOOK_COLUMNS_RANGE, BOOK_HEIGHT_UNITS_RANGE, BOOK_ROWS_RANGE } from '@/shared/types/book';
import { useTypeFontsFailed, useTypeMeasurer } from '@/shared/hooks/useTypeMeasurer';
import { bookDecorationRole } from '@/shared/utils/bookBodies';
import { bookFirstLayer, bookToolChangeHeight } from '@/shared/utils/bookFirstLayer';
import { bookInlayFonts, planBookInlays } from '@/shared/utils/bookInlays';
import { resolveBookPlan } from '@/shared/utils/bookPlan';
import { planFilledBookPlates } from '@/shared/utils/bookBinPlates';
import { invalidBookBins } from '@/shared/utils/bookBins';
import { lazyWithRetry } from '@/shared/utils/lazyWithRetry';
import { clamp } from '@/shared/utils/math';
import { FieldLabel, Hint, Readout, StepperField } from '../../panel/shared';
import { bookIssueMessage } from '../BookJacketEditor/labels';
import { BookStyleSettings } from './BookStyleSettings';
import { BookSeriesControls } from './BookSeriesControls';
import { useBookSeriesLink } from './useBookSeriesLink';
import { FIT_LABELS } from './fitLabels';
import { useBookExport } from './useBookExport';
import type { BookExportFormat } from './useBookExport';

const BookJacketEditor = lazyWithRetry(() =>
  import('../BookJacketEditor/BookJacketEditor').then((module) => ({
    default: module.BookJacketEditor,
  }))
);

const BookBinsEditor = lazyWithRetry(() =>
  import('../BookBinsEditor/BookBinsEditor').then((module) => ({ default: module.BookBinsEditor }))
);

const EXPORT_FORMATS: ReadonlyArray<{ format: BookExportFormat; labelKey: string }> = [
  { format: '3mf', labelKey: 'workshop.export.threeMf' },
  { format: 'stl', labelKey: 'workshop.export.stl' },
  { format: 'step', labelKey: 'workshop.export.step' },
  { format: 'json', labelKey: 'bookBox.file.exportBook' },
];

function millimetres(value: number): string {
  return value.toFixed(1);
}

export function BookPanel() {
  const t = useTranslation();
  const [editorOpen, setEditorOpen] = useState(false);
  const { structure, building } = useDesignerStore(
    useShallow((s) => ({
      structure: s.structure,
      building: s.generation.status !== 'complete' || s.generation.isDraft,
    }))
  );
  const id = useDesignerStore((s) => s.currentDesignId);
  const series = useBookSeriesLink(id);
  const inheritsSize = Boolean(series?.parent);
  const updateBook = useDesignerStore((s) => s.updateBook);
  const newDesign = useDesignerStore((s) => s.newDesign);
  const pose = useBookViewStore((s) => s.view.pose);
  const setPose = useBookViewStore((s) => s.setPose);
  const { printBedSize, printBedDepth } = useLayoutPrintBed();
  const bed = useMemo(
    () => ({ x: printBedSize, y: printBedDepth ?? printBedSize }),
    [printBedSize, printBedDepth]
  );
  const { exporting, exportBook } = useBookExport(bed);

  const book = structure?.kind === 'book' ? structure : null;
  const plan = useMemo(() => (book ? resolveBookPlan(book) : null), [book]);
  const filled = useMemo(() => (plan ? planFilledBookPlates(plan, bed) : null), [plan, bed]);
  const invalid = useMemo(() => (book ? invalidBookBins(book) : new Set<string>()), [book]);
  const fonts = bookInlayFonts(book);
  const measurer = useTypeMeasurer(fonts);
  const fontFailed = useTypeFontsFailed(fonts);
  const lettering = useMemo(
    () => (plan ? planBookInlays(plan, measurer) : { inlays: [], issues: {} }),
    [plan, measurer]
  );
  if (!book || !plan || !filled) return null;
  const { shell: layout } = filled;

  const issue = Object.values(lettering.issues)[0];
  const jacketIssue = (
    ['bands', ...book.jacket.decorations.map((_, index) => bookDecorationRole(index))] as const
  ).find((role) => lettering.issues[role]);
  const decorationsBlockExport = (fonts.length > 0 && !measurer) || issue !== undefined;
  const jacketMessage = jacketIssue && lettering.issues[jacketIssue];
  const orderConflicts = layout.plates.flatMap(
    ({ placements }) =>
      bookFirstLayer(
        book,
        placements.map((placement) => placement.piece),
        lettering.inlays
      ).conflicts ?? []
  );

  const toolChangeHeight = Math.max(
    0,
    ...layout.plates.map(({ placements }) =>
      bookToolChangeHeight(
        plan,
        placements.map(({ piece }) => piece)
      )
    )
  );
  const { columns, rows, heightUnits } = book;
  const closed = plan.closedSizeMm;
  const magnetOptions: SegmentedControlOption<string>[] = BOOK_MAGNET_SIZES.map((size) => ({
    value: size.id,
    disabled: inheritsSize,
    label: `${size.diameterMm} × ${size.heightMm} mm`,
  }));
  const setBed = (width: number, depth?: number): void => {
    useLayoutStore.getState().setPrintBedSize(width, depth);
  };
  const platesMessage = !filled.view.fits
    ? t('bookBox.print.tooLarge', { width: bed.x, depth: bed.y })
    : filled.bins.length > 0
      ? t('bookBox.inside.plates', { count: filled.view.plates.length })
      : layout.plates.length === 1
        ? t('bookBox.print.onePlate')
        : t('bookBox.print.plates', { plates: layout.plates.length });

  return (
    <div
      className="flex h-full min-w-0 flex-col pointer-coarse:[&_button:not([data-book-cell])]:min-h-11 pointer-coarse:[&_select]:min-h-11 pointer-coarse:[&_input:not([type=checkbox])]:min-h-11 pointer-coarse:[&_label:has(input[type=checkbox])]:min-h-11"
      data-testid="book-panel"
    >
      <div className="flex items-center justify-between border-b border-stroke-subtle px-4 py-3">
        <Button variant="ghost" size="sm" onClick={() => newDesign('bin')}>
          {`← ${t('binDesigner.newBin')}`}
        </Button>
      </div>

      <div className="relative flex-1 overflow-y-auto overflow-x-hidden scroll-pt-10 scrollbar-thin">
        <BookSeriesControls book={book} current={series} />
        <StickyGroupHeader title={t('common.size')} expanded onExpandedChange={() => {}}>
          <PanelSection>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-3">
              <StepperField
                touchTarget
                label={t('bookBox.size.columns')}
                info={t('bookBox.size.columnsInfo')}
                value={columns}
                disabled={inheritsSize}
                onChange={(value) =>
                  updateBook({
                    columns: clamp(value, BOOK_COLUMNS_RANGE.min, BOOK_COLUMNS_RANGE.max),
                  })
                }
                onStep={(delta) => updateBook({ columns: columns + delta })}
                min={BOOK_COLUMNS_RANGE.min}
                max={BOOK_COLUMNS_RANGE.max}
                size="md"
                fullWidth
                aria-label={t('bookBox.size.columns')}
              />
              <StepperField
                touchTarget
                label={t('bookBox.size.rows')}
                info={t('bookBox.size.rowsInfo')}
                value={rows}
                disabled={inheritsSize}
                onChange={(value) =>
                  updateBook({ rows: clamp(value, BOOK_ROWS_RANGE.min, BOOK_ROWS_RANGE.max) })
                }
                onStep={(delta) => updateBook({ rows: rows + delta })}
                min={BOOK_ROWS_RANGE.min}
                max={BOOK_ROWS_RANGE.max}
                size="md"
                fullWidth
                aria-label={t('bookBox.size.rows')}
              />
            </div>
            <div className="mt-3">
              <StepperField
                touchTarget
                label={t('bookBox.size.height')}
                unit="U"
                info={t('bookBox.size.heightInfo')}
                value={heightUnits}
                onChange={(value) =>
                  updateBook({
                    heightUnits: clamp(
                      value,
                      BOOK_HEIGHT_UNITS_RANGE.min,
                      BOOK_HEIGHT_UNITS_RANGE.max
                    ),
                  })
                }
                onStep={(delta) => updateBook({ heightUnits: heightUnits + delta })}
                min={BOOK_HEIGHT_UNITS_RANGE.min}
                max={BOOK_HEIGHT_UNITS_RANGE.max}
                size="md"
                fullWidth
                aria-label={t('bookBox.size.height')}
              />
            </div>
            <div className="mt-3 space-y-1">
              <Readout>
                {t('bookBox.size.closed', {
                  width: millimetres(closed.x),
                  depth: millimetres(closed.y),
                  height: millimetres(closed.z),
                })}
              </Readout>
              <Hint>{t('bookBox.size.holds', { columns, rows, height: heightUnits })}</Hint>
            </div>
          </PanelSection>
        </StickyGroupHeader>

        <StickyGroupHeader title={t('bookBox.inside.title')} expanded onExpandedChange={() => {}}>
          <PanelSection>
            <Suspense fallback={null}>
              <BookBinsEditor plan={plan} invalid={invalid} updateBook={updateBook} />
            </Suspense>
          </PanelSection>
        </StickyGroupHeader>

        <StickyGroupHeader title={t('bookBox.closure.title')} expanded onExpandedChange={() => {}}>
          <PanelSection>
            <Checkbox
              checked={book.snapLatch}
              disabled={inheritsSize}
              onChange={(snapLatch) => updateBook({ snapLatch })}
              label={t('bookBox.closure.latch')}
            />
            <Checkbox
              checked={book.closureMagnets}
              onChange={(closureMagnets) => updateBook({ closureMagnets })}
              label={t('bookBox.closure.magnets')}
            />
            {book.closureMagnets && (
              <>
                <FieldLabel info={t('bookBox.magnet.info')}>{t('bookBox.magnet.label')}</FieldLabel>
                <SegmentedControl
                  options={magnetOptions}
                  value={book.magnetId}
                  onChange={(magnetId) => updateBook({ magnetId })}
                  size="sm"
                  fullWidth
                  aria-label={t('bookBox.magnet.label')}
                />
                <div className="mt-2">
                  <Hint>
                    {t('bookBox.magnet.count', { magnets: 2 * plan.magnets.centers.length })}
                  </Hint>
                </div>
              </>
            )}
          </PanelSection>
        </StickyGroupHeader>

        <BookStyleSettings
          book={book}
          updateBook={updateBook}
          issues={lettering.issues}
          openEditor={() => setEditorOpen(true)}
          fontFailed={fontFailed}
          orderConflict={orderConflicts.length > 0}
          orderDetails={[
            ...new Set(orderConflicts.flatMap(({ inkName, hostName }) => [inkName, hostName])),
          ]
            .filter(Boolean)
            .join(', ')}
        />

        <StickyGroupHeader title={t('bookBox.fit.title')} expanded onExpandedChange={() => {}}>
          <PanelSection>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-2">
              {BOOK_FIT_KEYS.map((key) => {
                const label = t(FIT_LABELS[key]);
                if (key === 'latchClearanceMm' && !book.snapLatch) return null;
                const value = book.fit[key];
                const update = (next: number) => updateBook({ fit: { ...book.fit, [key]: next } });
                return (
                  <StepperField
                    touchTarget
                    key={key}
                    label={label}
                    unit="mm"
                    value={value}
                    disabled={
                      inheritsSize && (key === 'magnetBoreExtraMm' || key === 'latchClearanceMm')
                    }
                    onChange={update}
                    onStep={(delta) => update(value + delta * 0.05)}
                    {...BOOK_FIT_RANGES[key]}
                    step={0.05}
                    inputDecimals={2}
                    size="sm"
                    fullWidth
                    aria-label={label}
                  />
                );
              })}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  updateBook({
                    fit: inheritsSize
                      ? {
                          ...DEFAULT_BOOK_FIT_PROFILE,
                          magnetBoreExtraMm: book.fit.magnetBoreExtraMm,
                          latchClearanceMm: book.fit.latchClearanceMm,
                        }
                      : DEFAULT_BOOK_FIT_PROFILE,
                  })
                }
              >
                {t('bookBox.fit.reset')}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={exporting !== null}
                onClick={() => void exportBook('fitKit')}
              >
                {t(exporting === 'fitKit' ? 'bookBox.fit.buildingKit' : 'bookBox.fit.exportKit')}
              </Button>
            </div>
          </PanelSection>
        </StickyGroupHeader>

        <StickyGroupHeader title={t('bookBox.print.title')} expanded onExpandedChange={() => {}}>
          <PanelSection>
            <div className="space-y-2">
              <SettingsRow label={t('printBedInput.printerLabel')}>
                <PrinterPresetSelect width={bed.x} depth={bed.y} onChange={setBed} surface="book" />
              </SettingsRow>
              <SettingsRow label={t('settings.printBed')} unit="mm">
                <PrintBedInput width={bed.x} depth={bed.y} onChange={setBed} variant="compact" />
              </SettingsRow>
            </div>
            <div className="mt-3 flex items-start justify-between gap-2">
              {filled.view.fits ? (
                <Hint>{platesMessage}</Hint>
              ) : (
                <p role="alert" className="flex items-start gap-1.5 text-label text-warning">
                  <AlertTriangleIcon size="sm" />
                  {platesMessage}
                </p>
              )}
              <Button
                variant="ghost"
                size="sm"
                className="shrink-0"
                aria-pressed={pose === 'plate'}
                onClick={() => setPose(pose === 'plate' ? 'open' : 'plate')}
              >
                {pose === 'plate' ? t('bookBox.print.hidePlates') : t('bookBox.print.showPlates')}
              </Button>
            </div>
            {toolChangeHeight > 0 && (
              <Hint>{t('bookBox.jacket.toolHeight', { height: toolChangeHeight.toFixed(2) })}</Hint>
            )}
            {jacketIssue && jacketMessage && (
              <p className="mt-3 text-label text-warning" role="alert">
                {bookIssueMessage(t, jacketIssue, jacketMessage, book)}
              </p>
            )}
            <div className="mt-3 grid grid-cols-3 gap-2">
              {EXPORT_FORMATS.map(({ format, labelKey }) => (
                <Button
                  key={format}
                  variant={format === '3mf' ? 'primary' : 'secondary'}
                  size="sm"
                  disabled={
                    exporting !== null ||
                    (format !== 'json' &&
                      (decorationsBlockExport || invalid.size > 0 || !filled.view.fits))
                  }
                  onClick={() => void exportBook(format)}
                >
                  {t(labelKey)}
                </Button>
              ))}
            </div>
            <div className="mt-2">
              <Hint info={t('bookBox.export.info')}>
                {exporting === '3mf' && building
                  ? t('bookBox.export.waiting')
                  : t('bookBox.export.hint')}
              </Hint>
            </div>
          </PanelSection>
        </StickyGroupHeader>

        <StickyGroupHeader title={t('bookBox.assembly.title')} expanded onExpandedChange={() => {}}>
          <PanelSection>
            <ol className="list-decimal space-y-1 pl-4 text-label leading-relaxed text-content-secondary">
              <li>{t('bookBox.assembly.print')}</li>
              {book.closureMagnets && <li>{t('bookBox.assembly.magnets')}</li>}
              {book.snapLatch && <li>{t('bookBox.assembly.latch')}</li>}
              <li>{t('bookBox.assembly.pins', { length: Math.ceil(plan.hinge.pinLengthMm) })}</li>
            </ol>
          </PanelSection>
        </StickyGroupHeader>
      </div>
      {editorOpen && (
        <Suspense fallback={null}>
          <BookJacketEditor
            plan={plan}
            updateBook={updateBook}
            lettering={lettering}
            measurer={measurer}
            onClose={() => setEditorOpen(false)}
          />
        </Suspense>
      )}
    </div>
  );
}
