/**
 * Auto-save for book boxes.
 *
 * `useAutoSave` is bin-params-only. A book's row exists from the moment the
 * book does (`useDesignerInit` saves it), so this hook persists edits,
 * debounced, and takes a new picture once the edited book's exact mesh is up.
 * Saves merge over the loaded record (load → spread → save) so createdAt, the
 * name and the thumbnail survive. An edit inside the debounce is written at
 * once when another design opens, and a design switch waits for it through
 * `designSaveGate`.
 */
import { useCallback, useEffect, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { isOk } from '@/core/result';
import { designId as toDesignId } from '@/core/types';
import type { BookItemStructure } from '@/shared/types/book';
import type { ItemEnvelope } from '@/shared/types/item';
import { resolveBookPlan } from '@/shared/utils/bookPlan';
import { bookViewFramingBoxMm } from '@/shared/utils/bookView';
import {
  loadDesign,
  saveDesign,
  updateDesignThumbnail,
} from '@/features/bin-designer/storage/DesignerStorage';
import { saveSeriesBook } from '../storage/bookSeriesStorage';
import { useDesignerStore } from '../store';
import { useBookViewStore } from '../store/bookView';
import { captureThumbnailAtPreset } from '../utils/thumbnail';
import { registerOpenDesignFlush, trackDesignWrite } from './designSaveGate';
import { useLayoutPrintBed } from './useLayoutPrintBed';

const AUTO_SAVE_DELAY_MS = 1000;
/** Long enough for the lid to finish swinging and the finished mesh to be drawn. */
const THUMBNAIL_DELAY_MS = 500;

interface BookEdit {
  readonly id: string;
  readonly envelope: ItemEnvelope;
  readonly structure: BookItemStructure;
  readonly before: BookItemStructure;
}

/** Resolves false when the edit did not reach storage. */
async function persistBook(edit: BookEdit): Promise<boolean> {
  const existing = await loadDesign(toDesignId(edit.id));
  // Deleted while open: there is nowhere left to save it, and a switch held
  // for it would trap the user on a design that is gone.
  if (!isOk(existing)) return existing.error.code === 'STORAGE_NOT_FOUND';
  if (existing.value.variantOf || existing.value.seriesName) {
    try {
      await saveSeriesBook(toDesignId(edit.id), edit.structure, edit.envelope, edit.before);
      return true;
    } catch {
      return false;
    }
  }
  const result = await saveDesign({
    ...existing.value,
    kind: 'book',
    envelope: edit.envelope,
    structure: edit.structure,
  });
  return isOk(result);
}

export function useBookAutoSave(): void {
  const { itemKind, envelope, structure, currentDesignId, exact, needsThumbnailUpdate } =
    useDesignerStore(
      useShallow((s) => ({
        itemKind: s.itemKind,
        envelope: s.envelope,
        structure: s.structure,
        currentDesignId: s.currentDesignId,
        exact: s.generation.status === 'complete' && !s.generation.isDraft,
        needsThumbnailUpdate: s.needsThumbnailUpdate,
      }))
    );
  const onPlates = useBookViewStore((s) => s.view.pose === 'plate');
  const { printBedSize, printBedDepth } = useLayoutPrintBed();

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRef = useRef<BookEdit | null>(null);
  const seenRef = useRef<BookEdit | null>(null);

  const flush = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    const edit = pendingRef.current;
    if (!edit) return;
    pendingRef.current = null;
    trackDesignWrite(
      persistBook(edit).then((saved) => {
        // Kept for the gate's next round, unless a newer edit already waits.
        if (!saved && pendingRef.current === null && seenRef.current?.id === edit.id) {
          pendingRef.current = edit;
        }
        return saved;
      })
    );
  }, []);

  useEffect(() => registerOpenDesignFlush(flush), [flush]);
  // Leaving the designer inside the debounce would drop the edit.
  useEffect(() => flush, [flush]);

  useEffect(() => {
    const open =
      itemKind === 'book' && currentDesignId && envelope && structure?.kind === 'book'
        ? { id: currentDesignId, envelope, structure, before: structure }
        : null;

    // Another design is open: an edit still waiting belongs to the one before,
    // and the one now open is as storage has it.
    if (open?.id !== seenRef.current?.id) {
      flush();
      seenRef.current = open;
      return;
    }
    if (!open) return;
    if (seenRef.current?.envelope === envelope && seenRef.current.structure === structure) return;

    const before = pendingRef.current?.before ?? seenRef.current?.structure ?? structure;
    seenRef.current = open;
    pendingRef.current = { ...open, before: before?.kind === 'book' ? before : open.structure };
    useDesignerStore.getState().setNeedsThumbnailUpdate(true);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(flush, AUTO_SAVE_DELAY_MS);
  }, [itemKind, envelope, structure, currentDesignId, flush]);

  useEffect(() => {
    if (
      itemKind !== 'book' ||
      !currentDesignId ||
      structure?.kind !== 'book' ||
      !exact ||
      !needsThumbnailUpdate ||
      // The plates say how a book prints, not what it is.
      onPlates
    ) {
      return;
    }
    const id = currentDesignId;
    const timer = setTimeout(() => {
      const framing = bookViewFramingBoxMm(
        resolveBookPlan(structure),
        useBookViewStore.getState().view,
        { x: printBedSize, y: printBedDepth ?? printBedSize }
      );
      const thumbnail = captureThumbnailAtPreset({ ...framing, gridUnitMm: 1, heightUnitMm: 1 });
      if (!thumbnail) return;
      useDesignerStore.getState().setNeedsThumbnailUpdate(false);
      void updateDesignThumbnail(toDesignId(id), thumbnail);
    }, THUMBNAIL_DELAY_MS);
    return () => clearTimeout(timer);
  }, [
    itemKind,
    currentDesignId,
    structure,
    exact,
    needsThumbnailUpdate,
    onPlates,
    printBedSize,
    printBedDepth,
  ]);
}
