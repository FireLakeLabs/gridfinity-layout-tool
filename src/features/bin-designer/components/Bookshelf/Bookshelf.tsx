import { useEffect, useMemo, useRef, useState } from 'react';
import { isOk } from '@/core/result';
import { useToastStore } from '@/core/store/toast';
import type { DesignId } from '@/core/types';
import { Button, Checkbox, Input, Select } from '@/design-system';
import { useTranslation } from '@/i18n';
import { ConfirmDialog } from '@/shared/components/ConfirmDialog/ConfirmDialog';
import { ToolSwitcher } from '@/shared/components/ToolSwitcher';
import { deliverExport } from '@/shared/exportDestination/deliverExport';
import { exportBookSeriesJSON } from '@/shared/items/book/serializeBookDesign';
import { sanitizeFileName } from '../../utils/fileNaming';
import { primeExportFolder } from '@/shared/exportDestination/exportFolder';
import { useDesignerRouting } from '@/shared/hooks/useDesignerRouting';
import { bookDescriptor } from '@/shared/items/book/descriptor';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { createDefaultEnvelope } from '@/shared/items/defaultEnvelope';
import { bookSpineLabel } from '@/shared/types/book';
import { settleDesignSaves } from '../../hooks/designSaveGate';
import { deleteDesign, duplicateDesign, saveDesign } from '../../storage/DesignerStorage';
import {
  addBookToSeries,
  detachBookFromSeries,
  listShelfBooks,
  moveShelfBook,
  nameBookSeries,
} from '../../storage/bookSeriesStorage';
import type { SavedBook } from '../../storage/bookSeriesStorage';
import { subscribe } from '../../sync/designerEvents';
import type { BatchFormat } from './exportBookBatch';

const PAGE_SIZE = 48;
const FORMATS = ['3mf', 'stl', 'step'] as const;

function groupBooks(books: readonly SavedBook[]) {
  const ids = new Map(books.map((book) => [book.id, book]));
  const groups = new Map<DesignId | null, SavedBook[]>();
  for (const book of books) {
    const parent = book.variantOf ? ids.get(book.variantOf) : undefined;
    const key = parent?.seriesName ? parent.id : book.seriesName ? book.id : null;
    const group = groups.get(key);
    if (group) group.push(book);
    else groups.set(key, [book]);
  }
  return [...groups].map(([id, members]) => ({ root: id ? ids.get(id) : undefined, members }));
}

export function Bookshelf() {
  const t = useTranslation();
  const { navigateToDesign } = useDesignerRouting();
  const toast = useToastStore((s) => s.addToast);
  const [books, setBooks] = useState<SavedBook[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [focus, setFocus] = useState<DesignId | null>(null);
  const [selection, setSelection] = useState<ReadonlySet<DesignId>>(new Set());
  const [seriesName, setSeriesName] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<SavedBook | null>(null);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState<{ done: number; total: number } | null>(null);
  const exportController = useRef<AbortController | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let revision = 0;
    const read = async () => {
      const request = ++revision;
      try {
        if (!(await settleDesignSaves())) throw new Error('Book save failed');
        const loaded = await listShelfBooks();
        if (request === revision) {
          setBooks(loaded);
          setLoadFailed(false);
        }
      } catch {
        if (request === revision) setLoadFailed(true);
      }
    };
    void read();
    const unsubscribe = subscribe(() => {
      clearTimeout(timer);
      timer = setTimeout(() => void read(), 60);
    });
    return () => {
      revision += 1;
      clearTimeout(timer);
      unsubscribe();
      exportController.current?.abort();
    };
  }, []);

  const groups = useMemo(() => groupBooks(books ?? []), [books]);
  const matches = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return groups.flatMap(({ root, members }) =>
      members.flatMap((book) =>
        [
          book.name,
          book.structure.text.title.text,
          bookSpineLabel(book.structure),
          root?.seriesName,
        ].some((value) => value?.toLocaleLowerCase().includes(needle))
          ? [book.id]
          : []
      )
    );
  }, [groups, query]);
  const lastPage = Math.max(0, Math.ceil(matches.length / PAGE_SIZE) - 1);
  const currentPage = Math.min(page, lastPage);
  const visible = new Set(matches.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE));
  const selected = (books ?? []).filter(({ id }) => selection.has(id));
  const active = books?.find(({ id }) => id === focus);
  const activeGroup = groups.find(({ members }) => members.some(({ id }) => id === focus));
  const siblings = activeGroup?.members ?? [];
  const position = siblings.findIndex(({ id }) => id === focus);
  const series = groups.flatMap(({ root }) =>
    root && root.id !== active?.id ? [{ id: root.id, name: root.seriesName ?? root.name }] : []
  );

  const mutate = async (operation: () => Promise<void>) => {
    setBusy(true);
    try {
      await operation();
      setBooks(await listShelfBooks());
      setLoadFailed(false);
    } catch {
      toast(t('bookBox.shelf.failed'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const createBook = () =>
    void mutate(async () => {
      const structure = bookDescriptor.defaults();
      const envelope = createDefaultEnvelope(DEFAULT_BIN_PARAMS.featureColors);
      const saved = await saveDesign({
        name: t('bookBox.shelf.untitled'),
        kind: 'book',
        structure,
        envelope: bookDescriptor.syncEnvelope?.(structure, envelope) ?? envelope,
        thumbnail: null,
        exportFileNameConfig: null,
      });
      if (!isOk(saved)) throw new Error('Book creation failed');
      navigateToDesign(saved.value.id);
    });

  const exportSelection = async (batch: readonly SavedBook[], format: BatchFormat) => {
    if (exportController.current || !batch.length) return;
    primeExportFolder();
    const controller = new AbortController();
    exportController.current = controller;
    setExporting({ done: 0, total: 0 });
    try {
      const { exportBookBatch } = await import('./exportBookBatch');
      const outcome = await exportBookBatch(
        batch.map(({ name, structure }) => ({ name, structure })),
        format,
        controller.signal,
        (done, total) => setExporting({ done, total })
      );
      if (outcome === 'doesNotFit') toast(t('bookBox.shelf.plateFit'), 'error');
    } catch {
      if (!controller.signal.aborted) toast(t('workshop.export.failed'), 'error');
    } finally {
      exportController.current = null;
      setExporting(null);
    }
  };

  const exportSeries = (root: SavedBook) =>
    void mutate(async () => {
      primeExportFolder();
      if (!(await settleDesignSaves())) throw new Error('Book save failed');
      const rows = (await listShelfBooks()).filter(
        ({ id, variantOf }) => id === root.id || variantOf === root.id
      );
      const rootIndex = rows.findIndex(({ id }) => id === root.id);
      if (rootIndex < 0 || !rows[rootIndex].seriesName) throw new Error('Series no longer exists');
      const name = rows[rootIndex].seriesName;
      const json = exportBookSeriesJSON(
        name,
        rootIndex,
        rows.map(({ id, name, structure, overrides }) => ({
          name,
          structure,
          ...(id === root.id || !overrides?.book ? {} : { overrides: overrides.book }),
        }))
      );
      await deliverExport(
        new Blob([json], { type: 'application/json' }),
        `${sanitizeFileName(name) || 'book-series'}.json`
      );
    });

  const toggle = (id: DesignId) =>
    setSelection((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="flex h-dvh min-w-0 flex-col bg-surface text-content pointer-coarse:[&_button]:min-h-11 pointer-coarse:[&_select]:min-h-11 pointer-coarse:[&_input:not([type=checkbox])]:min-h-11 pointer-coarse:[&_label:has(input[type=checkbox])]:min-h-11 pointer-coarse:[&_label:has(input[type=checkbox])]:min-w-11 pointer-coarse:[&_label:has(input[type=checkbox])]:justify-center">
      <header className="flex flex-wrap items-center gap-3 border-b border-stroke-subtle px-4 py-3">
        <ToolSwitcher labelsFromXl />
      </header>
      <main className="mx-auto w-full max-w-6xl min-h-0 min-w-0 flex-1 space-y-5 overflow-y-auto overflow-x-hidden p-4 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-2xl font-semibold">{t('bookBox.shelf.title')}</h2>
          <Button variant="primary" disabled={busy} onClick={createBook}>
            {t('bookBox.new')}
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            aria-label={t('bookBox.shelf.search')}
            placeholder={t('bookBox.shelf.search')}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
          />
          <Button
            size="sm"
            variant="ghost"
            disabled={!matches.length}
            onClick={() => setSelection(new Set(matches))}
          >
            {t('binDesigner.bulk.selectAll')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={!selected.length}
            onClick={() => setSelection(new Set())}
          >
            {t('bookBox.shelf.clear')}
          </Button>
        </div>
        {exporting && (
          <div role="status" className="flex flex-wrap items-center gap-3 text-sm">
            {t('bookBox.shelf.progress', exporting)}
            <progress
              max={exporting.total || 1}
              value={exporting.done}
              aria-label={t('bookBox.shelf.export')}
            />
            <Button size="sm" onClick={() => exportController.current?.abort()}>
              {t('common.cancel')}
            </Button>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>{t('bookBox.shelf.selection', { count: selected.length })}</span>
          {FORMATS.map((format) => (
            <Button
              key={format}
              size="sm"
              disabled={!selected.length || Boolean(exporting)}
              aria-label={t('bookBox.shelf.exportFormat', { format: format.toUpperCase() })}
              onClick={() => void exportSelection(selected, format)}
            >
              {format.toUpperCase()}
            </Button>
          ))}
        </div>
        {active && (
          <section
            aria-label={active.name}
            className="space-y-3 rounded-lg border border-stroke-subtle bg-surface-elevated p-3"
          >
            <p className="break-words font-medium">
              {active.structure.text.title.text || active.name}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => navigateToDesign(active.id)}>
                {t('bookBox.shelf.open')}
              </Button>
              <Button
                size="sm"
                disabled={busy}
                onClick={() =>
                  void mutate(async () => {
                    const result = await duplicateDesign(
                      active.id,
                      t('bookBox.shelf.copy', { name: active.name })
                    );
                    if (!isOk(result)) throw new Error('Book duplication failed');
                    setFocus(result.value.id);
                  })
                }
              >
                {t('common.duplicate')}
              </Button>
              {([-1, 1] as const).map((direction) => {
                const neighbor = siblings.find((_, index) => index === position + direction);
                return (
                  <Button
                    key={direction}
                    size="sm"
                    disabled={busy || !neighbor}
                    onClick={() =>
                      neighbor &&
                      books &&
                      void mutate(() => moveShelfBook(active.id, neighbor.id, books))
                    }
                  >
                    {t(direction < 0 ? 'bookBox.shelf.moveLeft' : 'bookBox.shelf.moveRight')}
                  </Button>
                );
              })}
              <Button size="sm" disabled={busy} onClick={() => setDeleteTarget(active)}>
                {t('common.delete')}
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {!active.variantOf && (
                <form
                  className="flex flex-wrap items-center gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void mutate(() => nameBookSeries(active.id, seriesName));
                    setSeriesName('');
                  }}
                >
                  <Input
                    aria-label={t('bookBox.series.name')}
                    placeholder={active.seriesName ?? t('bookBox.series.name')}
                    value={seriesName}
                    maxLength={80}
                    onChange={(event) => setSeriesName(event.target.value)}
                  />
                  <Button type="submit" size="sm" disabled={busy || !seriesName.trim()}>
                    {t(active.seriesName ? 'bookBox.series.rename' : 'bookBox.series.create')}
                  </Button>
                </form>
              )}
              {!active.seriesName && series.length > 0 && (
                <Select
                  aria-label={t('bookBox.series.add')}
                  value={active.variantOf ?? ''}
                  disabled={busy}
                  options={[{ id: '', name: t('bookBox.series.add') }, ...series]}
                  onChange={(event) => {
                    const parent = series.find(({ id }) => id === event.target.value);
                    void mutate(() =>
                      parent
                        ? addBookToSeries(active.id, parent.id)
                        : detachBookFromSeries(active.id)
                    );
                  }}
                />
              )}
            </div>
          </section>
        )}
        {loadFailed ? (
          <p role="alert">{t('bookBox.shelf.failed')}</p>
        ) : books === null ? (
          <p role="status">{t('common.loading')}</p>
        ) : !matches.length ? (
          <p className="text-content-secondary">{t('bookBox.shelf.empty')}</p>
        ) : (
          groups.map(({ root, members }) => {
            const shown = members.filter(({ id }) => visible.has(id));
            if (!shown.length) return null;
            return (
              <section key={root?.id ?? 'standalone'} className="min-w-0 space-y-2">
                {root && (
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="break-words text-lg font-semibold">{root.seriesName}</h3>
                    {FORMATS.map((format) => (
                      <Button
                        key={format}
                        size="sm"
                        variant="ghost"
                        disabled={Boolean(exporting)}
                        aria-label={t('bookBox.series.export', { format: format.toUpperCase() })}
                        onClick={() => void exportSelection(members, format)}
                      >
                        {format.toUpperCase()}
                      </Button>
                    ))}
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => exportSeries(root)}
                    >
                      {t('bookBox.file.exportSeries')}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setSelection(new Set(members.map(({ id }) => id)))}
                    >
                      {t('bookBox.series.select')}
                    </Button>
                  </div>
                )}
                <ul className="flex min-h-52 items-end gap-2 overflow-x-auto border-b-4 border-stroke-strong bg-surface-elevated px-3 pt-3">
                  {shown.map(({ id, name, structure }) => {
                    const label = bookSpineLabel(structure) || structure.text.title.text || name;
                    return (
                      <li key={id} className="flex shrink-0 flex-col items-center gap-2 pb-2">
                        <Button
                          variant="ghost"
                          aria-label={label}
                          title={label}
                          aria-pressed={active?.id === id}
                          onClick={() => {
                            setFocus(id);
                            setSeriesName('');
                          }}
                          onDoubleClick={() => navigateToDesign(id)}
                          className="relative overflow-hidden rounded-sm border border-black/20 px-0 shadow-md aria-pressed:ring-2 aria-pressed:ring-accent"
                          style={{
                            height: 125 + structure.rows * 6,
                            width: 34 + structure.heightUnits * 4,
                            backgroundColor: structure.colors[structure.toolheads.spine],
                          }}
                        >
                          <span className="max-h-full truncate rounded bg-black/75 px-1 py-2 font-serif text-xs text-white [writing-mode:vertical-rl]">
                            {label}
                          </span>
                        </Button>
                        <Checkbox
                          checked={selection.has(id)}
                          onChange={() => toggle(id)}
                          aria-label={t('bookBox.shelf.selectBook', { name: label })}
                        />
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })
        )}
        {lastPage > 0 && (
          <div className="flex items-center gap-3">
            <Button size="sm" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>
              {t('bookBox.shelf.previous')}
            </Button>
            <span>{t('bookBox.shelf.page', { page: currentPage + 1, pages: lastPage + 1 })}</span>
            <Button
              size="sm"
              disabled={currentPage === lastPage}
              onClick={() => setPage(currentPage + 1)}
            >
              {t('bookBox.shelf.next')}
            </Button>
          </div>
        )}
      </main>
      <ConfirmDialog
        isOpen={deleteTarget !== null}
        title={t('common.delete')}
        destructive
        message={t(
          deleteTarget?.seriesName ? 'bookBox.shelf.deleteSeries' : 'bookBox.shelf.delete',
          { name: deleteTarget?.name ?? '' }
        )}
        confirmText={t('common.delete')}
        cancelText={t('common.cancel')}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (!deleteTarget) return;
          setDeleteTarget(null);
          void mutate(async () => {
            const result = await deleteDesign(deleteTarget.id);
            if (!isOk(result)) throw new Error('Book deletion failed');
            setFocus(null);
          });
        }}
      />
    </div>
  );
}
