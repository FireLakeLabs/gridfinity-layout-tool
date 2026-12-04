import { useEffect, useState } from 'react';
import { isOk } from '@/core/result';
import { useToastStore } from '@/core/store/toast';
import { designId } from '@/core/types';
import { Button, Input } from '@/design-system';
import { useTranslation } from '@/i18n';
import { useDesignerRouting } from '@/shared/hooks/useDesignerRouting';
import type { BookItemStructure, BookFixedRole } from '@/shared/types/book';
import type { BookSeriesField } from '@/shared/utils/bookSeries';
import { useDesignerStore } from '../../../store';
import type { SavedDesign } from '../../../types';
import { loadDesign } from '../../../storage/DesignerStorage';
import { saveSeriesBook } from '../../../storage/bookSeriesStorage';
import { settleDesignSaves } from '../../../hooks/designSaveGate';
import { BODY_LABELS } from '../BookJacketEditor/labels';
import { FIT_LABELS } from './fitLabels';
import { subscribe } from '../../../sync/designerEvents';

const LABELS: Partial<Record<BookSeriesField, string>> = {
  bands: 'bookBox.series.bands',
  pageTexture: 'bookBox.series.texture',
  decorations: 'bookBox.series.decorations',
  titleStyle: 'bookBox.series.titleStyle',
  author: 'bookBox.series.author',
  spineStyle: 'bookBox.series.spineStyle',
  magnetId: 'bookBox.magnet.label',
  closureMagnets: 'bookBox.closure.magnets',
  snapLatch: 'bookBox.closure.latch',
};

export function BookSeriesControls({ book }: { readonly book: BookItemStructure }) {
  const t = useTranslation();
  const id = useDesignerStore((s) => s.currentDesignId);
  const updateBook = useDesignerStore((s) => s.updateBook);
  const { navigateToDesign } = useDesignerRouting();
  const [link, setLink] = useState<{ row: SavedDesign; parent?: SavedDesign }>();
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    if (!id) return;
    let revision = 0;
    const refresh = async () => {
      const request = ++revision;
      const read = await loadDesign(designId(id));
      if (!isOk(read) || request !== revision) return;
      const row = read.value;
      const parent = row.variantOf ? await loadDesign(row.variantOf) : undefined;
      if (request === revision)
        setLink({ row, parent: parent && isOk(parent) ? parent.value : undefined });
    };
    void refresh();
    const unsubscribe = subscribe((event) => {
      if (event.id === id) void refresh();
    });
    return () => {
      revision += 1;
      unsubscribe();
    };
  }, [id]);

  const current = link?.row.id === id ? link : undefined;
  const fields = Object.keys(current?.row.overrides?.book ?? {}) as BookSeriesField[];
  const fieldLabel = (field: BookSeriesField): string => {
    const [group, item] = field.split('.');
    if (group === 'fit') return t(FIT_LABELS[item as keyof typeof FIT_LABELS]);
    if (group === 'color')
      return `${t('bookBox.color.section')} · ${t('bookBox.color.toolhead', { tool: Number(item) })}`;
    if (group === 'tool')
      return t('bookBox.color.partToolhead', { part: t(BODY_LABELS[item as BookFixedRole]) });
    return t(LABELS[field] ?? 'bookBox.series.shared');
  };
  const reset = async (field: BookSeriesField) => {
    if (!id) return;
    setResetting(true);
    try {
      if (!(await settleDesignSaves())) throw new Error('Book save failed');
      const state = useDesignerStore.getState();
      if (state.currentDesignId !== id || state.structure?.kind !== 'book' || !state.envelope)
        return;
      const saved = await saveSeriesBook(
        designId(id),
        state.structure,
        state.envelope,
        state.structure,
        field
      );
      if (useDesignerStore.getState().currentDesignId === id) updateBook(saved.structure);
    } catch {
      useToastStore.getState().addToast(t('bookBox.shelf.failed'), 'error');
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="space-y-2 border-b border-stroke-subtle px-4 py-3">
      <label className="block space-y-1 text-sm text-content-secondary">
        <span>{t('bookBox.series.volume')}</span>
        <Input
          aria-label={t('bookBox.series.volume')}
          maxLength={12}
          value={book.volume}
          onChange={(event) => updateBook({ volume: event.target.value })}
        />
      </label>
      {current?.row.seriesName && (
        <p className="text-sm text-content-secondary">
          {t('bookBox.series.shared', { name: current.row.seriesName })}
        </p>
      )}
      {current?.parent && (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            const parent = current.parent;
            if (parent) navigateToDesign(parent.id);
          }}
        >
          {t('bookBox.series.openShared', {
            name: current.parent.seriesName ?? current.parent.name,
          })}
        </Button>
      )}
      {current?.parent &&
        fields.map((field) => (
          <div key={field} className="flex items-center justify-between gap-2 text-sm">
            {fieldLabel(field)}
            <Button
              variant="ghost"
              size="sm"
              disabled={resetting}
              onClick={() => void reset(field)}
            >
              {t('bookBox.series.reset')}
            </Button>
          </div>
        ))}
    </div>
  );
}
