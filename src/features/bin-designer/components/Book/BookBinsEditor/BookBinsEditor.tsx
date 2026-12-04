import { useState } from 'react';
import { CONSTRAINTS, generateId } from '@/core/constants';
import { isOk } from '@/core/result';
import { useToastStore } from '@/core/store/toast';
import { Button, Checkbox, Input, Select } from '@/design-system';
import { useTranslation } from '@/i18n';
import { useBookViewStore } from '@/features/bin-designer/store/bookView';
import { saveDesign } from '@/features/bin-designer/storage/DesignerStorage';
import { BOOK_TOOLHEADS } from '@/shared/types/book';
import type { BookBin, BookStructure } from '@/shared/types/book';
import { bookBinSizeKey, matchingBookBin } from '@/shared/utils/bookBinParams';
import { canPlaceBookBin, firstBookBinFit } from '@/shared/utils/bookBins';
import type { BookPlan } from '@/shared/utils/bookPlan';
import { Hint, StepperField } from '../../panel/shared';

const BIN_DIMENSIONS = ['width', 'depth', 'height'] as const;

interface BookBinsEditorProps {
  readonly plan: BookPlan;
  readonly invalid: ReadonlySet<string>;
  readonly updateBook: (partial: Partial<BookStructure>) => void;
}

export function BookBinsEditor({ plan, invalid, updateBook }: BookBinsEditorProps) {
  const t = useTranslation();
  const { structure: book, step } = plan;
  const [activeId, select] = useState<string>();
  const [message, setMessage] = useState<string>();
  const [saving, setSaving] = useState(false);
  const addToast = useToastStore((s) => s.addToast);
  const setPose = useBookViewStore((s) => s.setPose);
  const active = book.bins.find(({ id }) => id === activeId);
  const cols = book.columns / step;
  const rows = book.rows / step;
  const count = cols * rows;
  const readout = (bin: BookBin): string => bin.label || `${bookBinSizeKey(bin)}U`;
  const freshBin = (x: number, y: number, size = step): BookBin => ({
    id: generateId(),
    x,
    y,
    width: size,
    depth: size,
    height: book.heightUnits,
    label: '',
    toolhead: 2,
  });

  function write(bins: BookBin[], activeBin?: BookBin): void {
    updateBook({ bins });
    select(activeBin?.id);
    setMessage(undefined);
    if (bins.length > 0) setPose('open');
  }

  function edit(bin: BookBin): void {
    if (!canPlaceBookBin(book, bin)) {
      setMessage(t('bookBox.inside.noRoom'));
      return;
    }
    write(
      book.bins.map((b) => (b.id === bin.id ? bin : b)),
      bin
    );
  }

  function cellAt(index: number): { x: number; y: number } {
    return { x: (index % cols) * step, y: (rows - 1 - Math.floor(index / cols)) * step };
  }

  function add(): void {
    const bin =
      firstBookBinFit(book, freshBin(0, 0, 1)) ??
      (book.halfPockets ? firstBookBinFit(book, freshBin(0, 0)) : null);
    if (bin) write([...book.bins, bin], bin);
    else setMessage(t('bookBox.inside.noRoom'));
  }

  function fill(): void {
    const bins = [...book.bins];
    for (let i = 0; i < count; i++) {
      const { x, y } = cellAt(i);
      const bin = freshBin(x, y);
      if (canPlaceBookBin({ ...book, bins }, bin)) bins.push(bin);
    }
    if (bins.length > book.bins.length) write(bins);
    else setMessage(t('bookBox.inside.noRoom'));
  }

  async function copyToDesigner(bin: BookBin): Promise<void> {
    setSaving(true);
    try {
      const result = await saveDesign({
        name: bin.label || t('bookBox.inside.matchingName', { size: bookBinSizeKey(bin) }),
        params: matchingBookBin(plan, bin),
        thumbnail: null,
        exportFileNameConfig: null,
      });
      if (isOk(result)) addToast(t('bookBox.inside.savedCopy'), 'success');
      else addToast(t('header.saveFailed'), 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3">
      <Checkbox
        checked={book.halfPockets}
        label={t('bookBox.inside.half')}
        onChange={(halfPockets) => updateBook({ halfPockets })}
      />
      <Checkbox
        checked={book.binMagnets}
        label={t('bookBox.inside.magnets')}
        onChange={(binMagnets) => updateBook({ binMagnets })}
      />
      {book.binMagnets && (
        <Hint>{t('bookBox.inside.magnetCount', { count: plan.binMagnets.centers.length })}</Hint>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" onClick={add}>
          {t('bookBox.inside.add')}
        </Button>
        <Button variant="secondary" size="sm" onClick={fill}>
          {t('bookBox.inside.fill')}
        </Button>
      </div>
      {book.bins.length > 0 && (
        <div className="space-y-2">
          <Hint>{t('bookBox.inside.moveHint')}</Hint>
          <div className="overflow-x-auto">
            <div
              className="grid [grid-template-columns:var(--book-grid)] gap-px rounded border border-stroke-subtle bg-stroke-subtle pointer-coarse:[grid-template-columns:var(--book-touch-grid)]"
              style={
                {
                  '--book-grid': `repeat(${cols}, minmax(0, 1fr))`,
                  '--book-touch-grid': `repeat(${cols}, minmax(44px, 1fr))`,
                } as React.CSSProperties
              }
            >
              {plan.cells.map((_, i) => {
                const { x, y } = cellAt(i);
                const bin = book.bins.find(
                  (b) =>
                    !invalid.has(b.id) &&
                    x >= b.x &&
                    x < b.x + b.width &&
                    y >= b.y &&
                    y < b.y + b.depth
                );
                return (
                  <Button
                    key={i}
                    data-book-cell=""
                    type="button"
                    variant="ghost"
                    size="sm"
                    tabIndex={!bin || (x === bin.x && y === bin.y) ? undefined : -1}
                    className="aspect-square h-auto min-w-0 rounded-none bg-surface p-0"
                    style={
                      bin
                        ? {
                            backgroundColor: book.colors[bin.toolhead],
                            opacity: active?.id === bin.id ? 1 : 0.65,
                          }
                        : undefined
                    }
                    aria-label={
                      bin ? readout(bin) : t('bookBox.inside.cell', { x: x + step, y: y + step })
                    }
                    aria-pressed={bin ? active?.id === bin.id : undefined}
                    onClick={() => {
                      if (bin) {
                        select(bin.id);
                        setMessage(undefined);
                      } else if (active) edit({ ...active, x, y });
                    }}
                  />
                );
              })}
            </div>
          </div>
          <Select
            size="sm"
            aria-label={t('bookBox.inside.bin')}
            value={active?.id ?? ''}
            onChange={(event) => select(event.target.value)}
            options={[
              { id: '', name: t('bookBox.inside.bin') },
              ...book.bins.map((bin, i) => ({ id: bin.id, name: `${i + 1}. ${readout(bin)}` })),
            ]}
          />
        </div>
      )}
      {active && (
        <div className="space-y-2">
          <Input
            aria-label={t('common.label')}
            placeholder={t('common.label')}
            value={active.label}
            maxLength={CONSTRAINTS.LABEL_MAX_LENGTH}
            onChange={(event) =>
              write(
                book.bins.map((bin) =>
                  bin.id === active.id ? { ...bin, label: event.target.value } : bin
                ),
                active
              )
            }
          />
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-2">
            {BIN_DIMENSIONS.map((field) => {
              const label = t(field === 'height' ? 'bookBox.size.height' : `common.${field}`);
              const min = field === 'height' ? CONSTRAINTS.MIN_BIN_HEIGHT : step;
              const max =
                field === 'height'
                  ? book.heightUnits
                  : field === 'width'
                    ? book.columns
                    : book.rows;
              return (
                <StepperField
                  touchTarget
                  key={field}
                  label={label}
                  value={active[field]}
                  min={min}
                  max={max}
                  onChange={(value) => edit({ ...active, [field]: value })}
                  onStep={(delta) =>
                    edit({
                      ...active,
                      [field]: Math.max(
                        min,
                        Math.min(max, active[field] + delta * (field === 'height' ? 1 : step))
                      ),
                    })
                  }
                  aria-label={label}
                  size="sm"
                  fullWidth
                />
              );
            })}
            <Select
              aria-label={t('bookBox.inside.toolhead')}
              size="sm"
              value={active.toolhead}
              onChange={(event) => {
                const toolhead = BOOK_TOOLHEADS.find((tool) => String(tool) === event.target.value);
                if (toolhead)
                  write(
                    book.bins.map((bin) => (bin.id === active.id ? { ...bin, toolhead } : bin)),
                    active
                  );
              }}
              options={BOOK_TOOLHEADS.map((tool) => ({ id: String(tool), name: `T${tool}` }))}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => edit({ ...active, width: active.depth, depth: active.width })}
            >
              {t('bookBox.inside.rotate')}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={saving || invalid.has(active.id)}
              onClick={() => void copyToDesigner(active)}
            >
              {t('bookBox.inside.saveCopy')}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => write(book.bins.filter(({ id }) => id !== active.id))}
            >
              {t('bookBox.inside.remove')}
            </Button>
          </div>
        </div>
      )}
      {(message || invalid.size > 0) && (
        <p className="text-sm text-warning" role="status">
          {message ?? t('bookBox.inside.invalid')}
        </p>
      )}
    </div>
  );
}
