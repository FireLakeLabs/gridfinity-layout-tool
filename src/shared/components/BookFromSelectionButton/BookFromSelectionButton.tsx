import { useState } from 'react';
import { isOk } from '@/core/result';
import { useToastStore } from '@/core/store/toast';
import type { Bin, Layout } from '@/core/types';
import { Button } from '@/design-system';
import { useTranslation } from '@/i18n';
import { useDesignerRouting } from '@/shared/hooks/useDesignerRouting';
import { useFeatureFlag } from '@/shared/hooks/useFeatureFlag';

export function BookFromSelectionButton({
  layout,
  bins,
}: {
  readonly layout: Layout;
  readonly bins: readonly Bin[];
}) {
  const t = useTranslation();
  const enabled = useFeatureFlag('book_box');
  const { navigateToDesign } = useDesignerRouting();
  const addToast = useToastStore((s) => s.addToast);
  const [busy, setBusy] = useState(false);
  if (!enabled || bins.length === 0) return null;

  async function create(): Promise<void> {
    setBusy(true);
    const route = window.location.href;
    try {
      const { createBookFromSelection } = await import('./createBookFromSelection');
      const saved = await createBookFromSelection(layout, bins, t('bookBox.selection.name'));
      if (!saved) addToast(t('bookBox.selection.noFit'), 'error');
      else if (isOk(saved)) {
        if (window.location.href === route) navigateToDesign(saved.value.id);
      } else addToast(t('header.saveFailed'), 'error');
    } catch {
      addToast(t('header.saveFailed'), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button variant="secondary" size="sm" disabled={busy} onClick={() => void create()}>
      {t('bookBox.selection.create')}
    </Button>
  );
}
