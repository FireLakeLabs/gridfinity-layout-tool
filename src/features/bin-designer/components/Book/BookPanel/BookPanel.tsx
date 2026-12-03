/**
 * Left-pane editor for a book box: how many cells it holds and how tall a bin
 * it closes over, the closure magnet, and printing (the bed it is laid out
 * for and the files it exports).
 */
import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useLayoutStore } from '@/core/store/layout';
import { AlertTriangleIcon, Button, SegmentedControl } from '@/design-system';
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
import { BOOK_MAGNET_SIZES } from '@/shared/constants/bookFit';
import { BOOK_COLUMNS_RANGE, BOOK_HEIGHT_UNITS_RANGE, BOOK_ROWS_RANGE } from '@/shared/types/book';
import { resolveBookPlan } from '@/shared/utils/bookPlan';
import { planBookPlates } from '@/shared/utils/bookPlates';
import { clamp } from '@/shared/utils/math';
import { FieldLabel, Hint, Readout, StepperField } from '../../panel/shared';
import { useBookExport } from './useBookExport';
import type { BookExportFormat } from './useBookExport';

const EXPORT_FORMATS: ReadonlyArray<{ format: BookExportFormat; labelKey: string }> = [
  { format: '3mf', labelKey: 'workshop.export.threeMf' },
  { format: 'stl', labelKey: 'workshop.export.stl' },
  { format: 'step', labelKey: 'workshop.export.step' },
];

function millimetres(value: number): string {
  return value.toFixed(1);
}

export function BookPanel() {
  const t = useTranslation();
  const { structure, building } = useDesignerStore(
    useShallow((s) => ({
      structure: s.structure,
      building: s.generation.status !== 'complete' || s.generation.isDraft,
    }))
  );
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
  const layout = useMemo(() => (plan ? planBookPlates(plan, bed) : null), [plan, bed]);
  if (!book || !plan || !layout) return null;

  const { columns, rows, heightUnits } = book;
  const closed = plan.closedSizeMm;
  const magnetOptions: SegmentedControlOption<string>[] = BOOK_MAGNET_SIZES.map((size) => ({
    value: size.id,
    label: `${size.diameterMm} × ${size.heightMm} mm`,
  }));
  const setBed = (width: number, depth?: number): void => {
    useLayoutStore.getState().setPrintBedSize(width, depth);
  };
  const platesMessage = !layout.fits
    ? t('bookBox.print.tooLarge', { width: bed.x, depth: bed.y })
    : layout.plates.length === 1
      ? t('bookBox.print.onePlate')
      : t('bookBox.print.plates', { plates: layout.plates.length });

  return (
    <div className="flex h-full flex-col" data-testid="book-panel">
      <div className="flex items-center justify-between border-b border-stroke-subtle px-4 py-3">
        <Button variant="ghost" size="sm" onClick={() => newDesign('bin')}>
          {`← ${t('binDesigner.newBin')}`}
        </Button>
      </div>

      <div className="relative flex-1 overflow-y-scroll scrollbar-thin">
        <StickyGroupHeader title={t('common.size')} expanded onExpandedChange={() => {}}>
          <PanelSection>
            <div className="grid grid-cols-2 gap-3">
              <StepperField
                label={t('bookBox.size.columns')}
                info={t('bookBox.size.columnsInfo')}
                value={columns}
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
                label={t('bookBox.size.rows')}
                info={t('bookBox.size.rowsInfo')}
                value={rows}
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

        <StickyGroupHeader title={t('bookBox.closure.title')} expanded onExpandedChange={() => {}}>
          <PanelSection>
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
              <Hint>{t('bookBox.magnet.count', { magnets: 2 * plan.magnets.centers.length })}</Hint>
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
              {layout.fits ? (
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
            <div className="mt-3 grid grid-cols-3 gap-2">
              {EXPORT_FORMATS.map(({ format, labelKey }) => (
                <Button
                  key={format}
                  variant={format === '3mf' ? 'primary' : 'secondary'}
                  size="sm"
                  disabled={exporting !== null}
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
              <li>{t('bookBox.assembly.magnets')}</li>
              <li>{t('bookBox.assembly.pins', { length: Math.ceil(plan.hinge.pinLengthMm) })}</li>
            </ol>
          </PanelSection>
        </StickyGroupHeader>
      </div>
    </div>
  );
}
