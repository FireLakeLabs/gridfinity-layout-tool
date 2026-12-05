import { useEffect, useRef, useState } from 'react';
import { Button, Checkbox, ConfirmDialog, Dialog, Input, Select } from '@/design-system';
import { useTranslation } from '@/i18n';
import { BOOK_SVG_MAX_BYTES } from '@/shared/constants/bookArtwork';
import { BOOK_INLAY_MIN_CAP_HEIGHT_MM, BOOK_INLAY_MIN_LINE_MM } from '@/shared/constants/bookFit';
import { BOOK_TEXT_CAP_RANGE, BOOK_TEXT_MAX_LENGTH, BOOK_TEXT_ROLES } from '@/shared/types/book';
import type { BookStructure, BookTextSetting } from '@/shared/types/book';
import {
  BOOK_ART_MAX_MM,
  BOOK_DECORATION_LIMIT,
  BOOK_FACES,
  BOOK_MARKS,
} from '@/shared/types/bookJacket';
import type {
  BookArtRegion,
  BookDecoration,
  BookFace,
  BookPlacement,
} from '@/shared/types/bookJacket';
import {
  bookDecorationIndex,
  bookDecorationRole,
  BOOK_INLAY_HOSTS,
} from '@/shared/utils/bookBodies';
import { artBounds } from '@/shared/utils/bookArt';
import { BOOK_INLAY_FONT } from '@/shared/utils/bookInlays';
import type { BookInkRole, planBookInlays } from '@/shared/utils/bookInlays';
import { BOOK_FONTS } from '@/shared/types/bookJacket';
import type { BookPlan } from '@/shared/utils/bookPlan';
import { bookTemplate } from '@/shared/utils/bookTemplates';
import {
  BOOK_DISPLAY_FONT,
  illustratedBookCover,
  illustratedBookFitsSize,
} from '@/shared/utils/bookIllustratedCover';
import { useTypeMeasurer } from '@/shared/hooks/useTypeMeasurer';
import { moveBookPanel } from '@/shared/utils/bookPanelChildren';
import type { TypeMeasurer } from '@/shared/utils/typePlan';
import { StepperField } from '../../panel/shared';
import type { BookSvgError } from './bookSvg';
import { BookArtworkTimeout, runBookArtwork } from './runBookArtwork';
import type { BookArtRepairReport } from '@/shared/utils/bookArtRepair';
import { BookArtworkRepairDialog } from './BookArtworkRepairDialog';
import type { RepairPreview } from './BookArtworkRepairDialog';
import { JacketBoard } from './JacketBoard';
import {
  bookIssueMessage,
  bookRoleLabel,
  DECORATION_LABELS,
  FACE_LABELS,
  INLAY_MESSAGES,
} from './labels';

const SVG_ERRORS = {
  size: 'bookBox.jacket.svgSize',
  xml: 'bookBox.jacket.svgXml',
  text: 'bookBox.jacket.svgText',
  open: 'bookBox.jacket.svgOpen',
  unsupported: 'bookBox.jacket.svgUnsupported',
  transform: 'bookBox.jacket.svgTransform',
  topology: 'bookBox.jacket.svgTopology',
  colors: 'bookBox.jacket.svgColors',
  empty: 'bookBox.jacket.svgEmpty',
} as const satisfies Record<BookSvgError, string>;

interface EditorProps {
  readonly plan: BookPlan;
  readonly updateBook: (
    partial: Partial<BookStructure> | ((current: BookStructure) => Partial<BookStructure>)
  ) => void;
  readonly lettering: ReturnType<typeof planBookInlays>;
  readonly measurer: TypeMeasurer | null;
  readonly onClose: () => void;
}

type ArtworkApplyError = 'bookBox.jacket.limit' | 'bookBox.jacket.presetChanged';

const PANEL_FIELDS = [
  ['widthMm', 'bookBox.jacket.panelWidth', 2],
  ['heightMm', 'bookBox.jacket.panelHeight', 2],
  ['radiusMm', 'bookBox.jacket.panelRadius', 0],
  ['outlineMm', 'bookBox.jacket.panelOutlineWidth', BOOK_INLAY_MIN_LINE_MM],
] as const;

const defaultPosition = (face: BookFace): BookPlacement => ({ face, x: 50, y: 50, turn: 0 });

const sameBookPresetValue = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function keepBookPresetEdits<T extends object>(before: T, current: T, proposed: T): T {
  const result = { ...proposed };
  for (const key of Object.keys(current) as (keyof T)[]) {
    if (!sameBookPresetValue(before[key], current[key])) result[key] = current[key];
  }
  return result;
}

export function BookJacketEditor({ plan, updateBook, lettering, measurer, onClose }: EditorProps) {
  const t = useTranslation();
  const book = plan.structure;
  const { decorations, bands, pageTexture } = book.jacket;
  const [activeFace, setActiveFace] = useState<BookFace>('frontCover');
  const [selected, setSelected] = useState<BookInkRole | null>(null);
  const [svgError, setSvgError] = useState<string | null>(null);
  const [repairArt, setRepairArt] = useState(true);
  const [confirmPreset, setConfirmPreset] = useState(false);
  const [artChange, setArtChange] = useState<BookArtRepairReport | null>(null);
  const [reviewRepair, setReviewRepair] = useState<RepairPreview | null>(null);
  const [processingArt, setProcessingArt] = useState(false);
  const [retryLarger, setRetryLarger] = useState<(() => void) | null>(null);
  const presetFits = illustratedBookFitsSize(book);
  const [pendingArt, setPendingArt] = useState<BookArtRegion[] | null>(null);
  const displayMeasurer = useTypeMeasurer(pendingArt ? [BOOK_DISPLAY_FONT] : []);
  const fileRequest = useRef(0);
  const artworkJob = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      fileRequest.current += 1;
      artworkJob.current?.abort();
    },
    []
  );
  const startArtworkJob = () => {
    artworkJob.current?.abort();
    const controller = new AbortController();
    artworkJob.current = controller;
    return controller.signal;
  };
  const svgInput = useRef<HTMLInputElement>(null);
  const textRole = BOOK_TEXT_ROLES.find((role) => role === selected);
  const legacy = textRole ? book.text[textRole] : undefined;
  const index = selected ? bookDecorationIndex(selected) : null;
  const item = index === null ? undefined : decorations[index];
  const placement =
    item ??
    legacy?.placement ??
    (textRole
      ? ({
          ...defaultPosition(BOOK_INLAY_HOSTS[textRole]),
          turn: textRole === 'spineText' ? 90 : 0,
        } as const)
      : undefined);
  const canAdd = decorations.length < BOOK_DECORATION_LIMIT;
  const letter = item?.kind === 'text' ? item : legacy;
  const selectedIssue = selected ? lettering.issues[selected] : undefined;

  const updateDecoration = (at: number, next: BookDecoration) => {
    const before = decorations[at];
    if (before.kind === 'panel' && next.kind === 'panel') {
      updateBook(moveBookPanel(plan, lettering.inlays, at, before, next));
      return;
    }
    updateBook({
      jacket: {
        ...book.jacket,
        decorations: decorations.map((decoration, i) => (i === at ? next : decoration)),
      },
    });
  };

  const updateLetter = (changes: Partial<BookTextSetting>) => {
    if (textRole && legacy)
      updateBook({ text: { ...book.text, [textRole]: { ...legacy, ...changes } } });
    if (index !== null && item?.kind === 'text') updateDecoration(index, { ...item, ...changes });
  };

  const position = (changes: Partial<BookPlacement>) => {
    if (!placement) return;
    if (item && index !== null) {
      if (item.kind === 'panel') {
        if (changes.face === 'spine') return;
        updateDecoration(index, { ...item, ...changes, face: changes.face ?? item.face });
      } else updateDecoration(index, { ...item, ...changes });
    } else updateLetter({ placement: { ...placement, ...changes } });
    if (changes.face) setActiveFace(changes.face);
  };

  const add = (entry: BookDecoration) => {
    if (!canAdd) return;
    updateBook({ jacket: { ...book.jacket, decorations: [...decorations, entry] } });
    setSelected(bookDecorationRole(decorations.length));
    setActiveFace(entry.face);
  };

  const appendArtwork = (entry: BookDecoration): ArtworkApplyError | undefined => {
    const outcome = { added: false };
    updateBook((current) => {
      if (current.jacket.decorations.length >= BOOK_DECORATION_LIMIT) return {};
      outcome.added = true;
      return { jacket: { ...current.jacket, decorations: [...current.jacket.decorations, entry] } };
    });
    if (!outcome.added) return 'bookBox.jacket.limit';
    setSelected(null);
    setActiveFace(entry.face);
  };

  const choose = (role: BookInkRole, face: BookFace) => {
    setSelected(role);
    setActiveFace(face);
  };

  const readSvg = async (file: File) => {
    const request = ++fileRequest.current;
    const signal = startArtworkJob();
    setPendingArt(null);
    setReviewRepair(null);
    setArtChange(null);
    setSvgError(null);
    setProcessingArt(true);
    setRetryLarger(null);
    try {
      if (file.size > BOOK_SVG_MAX_BYTES) {
        setSvgError(SVG_ERRORS.size);
        return;
      }
      const reply = await runBookArtwork(
        { kind: 'svg', bytes: new Uint8Array(await file.arrayBuffer()) },
        signal
      );
      if (request !== fileRequest.current || reply.kind !== 'svg') return;
      if ('error' in reply.parsed) setSvgError(SVG_ERRORS[reply.parsed.error]);
      else setPendingArt(reply.parsed.regions);
    } catch (error) {
      if (request === fileRequest.current)
        setSvgError(
          error instanceof BookArtworkTimeout ? 'bookBox.jacket.artTimeout' : SVG_ERRORS.xml
        );
    } finally {
      if (request === fileRequest.current) setProcessingArt(false);
    }
  };

  const prepareArtwork = async (
    regions: BookArtRegion[],
    size: number,
    apply: (
      art: BookArtRegion[],
      actualSize: number,
      acceptedDetailLoss: boolean
    ) => ArtworkApplyError | undefined,
    fallbackSize?: number,
    larger?: () => void
  ) => {
    const request = ++fileRequest.current;
    const signal = startArtworkJob();
    setProcessingArt(true);
    setRetryLarger(null);
    setArtChange(null);
    setSvgError(null);
    try {
      const reply = await runBookArtwork(
        {
          kind: 'repair',
          regions,
          size,
          enabled: repairArt,
          fallbackSize,
        },
        signal
      );
      if (request !== fileRequest.current || reply.kind !== 'repair') return;
      const { result } = reply;
      if (result.issue && !result.candidate) {
        if (larger) setRetryLarger(() => larger);
        setSvgError(
          result.issue === 'fidelity'
            ? 'bookBox.jacket.repairFidelity'
            : result.issue === 'stroke'
              ? 'bookBox.jacket.artThin'
              : INLAY_MESSAGES[result.issue]
        );
        return;
      }
      const picture = result.issue ? result.candidate : result;
      if (!picture) return;
      const { repairReport, regions: printable } = picture;
      const acceptedDetailLoss = Boolean(result.issue || repairReport.removed.length);
      const accept = () => {
        if (request !== fileRequest.current) return;
        const error = apply(printable, reply.size, acceptedDetailLoss);
        if (error) {
          setReviewRepair(null);
          setSvgError(error);
          return;
        }
        setArtChange(picture.changedPercent > 0 ? repairReport : null);
        setPendingArt(null);
        setReviewRepair(null);
      };
      if (acceptedDetailLoss)
        setReviewRepair({
          before: regions,
          after: printable,
          report: repairReport,
          fidelityRejected: Boolean(result.issue),
          accept,
          larger,
        });
      else accept();
    } catch (error) {
      if (request === fileRequest.current)
        setSvgError(
          error instanceof BookArtworkTimeout ? 'bookBox.jacket.artTimeout' : SVG_ERRORS.xml
        );
    } finally {
      if (request === fileRequest.current) setProcessingArt(false);
    }
  };

  const importArt = async () => {
    if (!pendingArt || !canAdd) return;
    const host = plan.jacket.faces[activeFace];
    const { xMax, yMax } = artBounds(pendingArt.flatMap(({ outer }) => outer));
    const sizeMm =
      Math.floor(10 * Math.min(BOOK_ART_MAX_MM, host.width / xMax, host.height / yMax)) / 10;
    await prepareArtwork(
      pendingArt,
      Math.min(sizeMm, 30),
      (regions, actualSize, acceptedDetailLoss) =>
        appendArtwork({
          ...defaultPosition(activeFace),
          kind: 'art',
          toolhead: 3,
          sizeMm: actualSize,
          ...(acceptedDetailLoss ? { acceptedDetailLoss } : {}),
          regions,
        }),
      sizeMm
    );
  };

  const applyIllustratedCover = async (larger = false) => {
    setConfirmPreset(false);
    if (!pendingArt || !displayMeasurer || !presetFits) return;
    const style = illustratedBookCover(plan, displayMeasurer, {
      coverColor: book.colors[1],
      title: book.text.title.text,
      subtitle: book.text.author.text,
      regions: pendingArt,
      artScale: larger ? 0.95 : undefined,
    });
    const icon = style.jacket.decorations.find((item) => item.kind === 'art');
    if (!icon) return;
    await prepareArtwork(
      icon.regions,
      icon.sizeMm,
      (regions, _size, acceptedDetailLoss) => {
        const outcome = { applied: true };
        updateBook((current) => {
          // A template replaces the layer list. Keep an intervening jacket edit
          // intact and let the user reapply the template from that state.
          if (
            !sameBookPresetValue(current.jacket.decorations, book.jacket.decorations) ||
            current.columns !== book.columns ||
            current.rows !== book.rows ||
            current.heightUnits !== book.heightUnits
          ) {
            outcome.applied = false;
            return {};
          }
          return {
            jacket: {
              ...keepBookPresetEdits(book.jacket, current.jacket, style.jacket),
              decorations: style.jacket.decorations.map((item) =>
                item === icon
                  ? { ...icon, regions, ...(acceptedDetailLoss ? { acceptedDetailLoss } : {}) }
                  : item
              ),
            },
            colors: keepBookPresetEdits(book.colors, current.colors, style.colors),
            toolheads: keepBookPresetEdits(book.toolheads, current.toolheads, style.toolheads),
            text: {
              title: keepBookPresetEdits(book.text.title, current.text.title, style.text.title),
              author: keepBookPresetEdits(book.text.author, current.text.author, style.text.author),
              spineText: keepBookPresetEdits(
                book.text.spineText,
                current.text.spineText,
                style.text.spineText
              ),
            },
          };
        });
        if (!outcome.applied) return 'bookBox.jacket.presetChanged';
        setSelected(null);
        setActiveFace('frontCover');
      },
      undefined,
      larger
        ? undefined
        : () => {
            setReviewRepair(null);
            void applyIllustratedCover(true);
          }
    );
  };

  const describeRepair = ({ widenedGaps, thickenedLines, removed }: BookArtRepairReport) =>
    t('bookBox.jacket.repairDetails', {
      gaps: widenedGaps,
      lines: thickenedLines,
      removed: removed.length,
    });

  const move = (role: BookInkRole, face: BookFace, x: number, y: number) => {
    const at = bookDecorationIndex(role);
    const original = at === null ? undefined : decorations[at];
    if (at !== null && original) updateDecoration(at, { ...original, x, y });
    const legacyRole = BOOK_TEXT_ROLES.find((r) => r === role);
    if (legacyRole) {
      const field = book.text[legacyRole];
      const turn = field.placement?.turn ?? (legacyRole === 'spineText' ? 90 : 0);
      updateBook({
        text: { ...book.text, [legacyRole]: { ...field, placement: { face, x, y, turn } } },
      });
    }
  };

  const axisField = (axis: 'x' | 'y') => {
    if (!placement) return null;
    const name = t(axis === 'x' ? 'bookBox.jacket.horizontal' : 'bookBox.jacket.vertical');
    const value = placement[axis];
    return (
      <StepperField
        touchTarget
        key={axis}
        label={name}
        aria-label={name}
        unit="%"
        size="sm"
        fullWidth
        min={0}
        max={100}
        step={5}
        value={value}
        onChange={(next) => position({ [axis]: next })}
        onStep={(delta) => position({ [axis]: Math.min(100, Math.max(0, value + delta * 5)) })}
      />
    );
  };

  return (
    <>
      <Dialog.Root open onClose={onClose} size="xl">
        <Dialog.Header title={t('bookBox.jacket.editor')} closeAriaLabel={t('common.close')} />
        <Dialog.Body>
          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[minmax(0,1fr)_15rem] pointer-coarse:[&_button]:min-h-11 pointer-coarse:[&_select]:min-h-11 pointer-coarse:[&_input:not([type=checkbox])]:min-h-11 pointer-coarse:[&_label:has(input[type=checkbox])]:min-h-11">
            <div className="space-y-3">
              <JacketBoard
                plan={plan}
                inks={lettering.inlays}
                issues={lettering.issues}
                measurer={measurer}
                selected={selected}
                activeFace={activeFace}
                onSelect={(ink) => choose(ink.role, ink.face)}
                onFace={setActiveFace}
                onMove={(ink, x, y) => move(ink.role, ink.face, x, y)}
              />
              <p className="text-label text-content-secondary">
                {t('bookBox.inlay.minimums', {
                  cap: BOOK_INLAY_MIN_CAP_HEIGHT_MM,
                  line: BOOK_INLAY_MIN_LINE_MM,
                })}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!canAdd}
                  onClick={() =>
                    add({
                      ...defaultPosition(activeFace),
                      kind: 'text',
                      toolhead: 3,
                      text: '',
                      capHeightMm: 8,
                    })
                  }
                >
                  {t('bookBox.jacket.text')}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!canAdd || activeFace === 'spine'}
                  onClick={() => {
                    if (activeFace === 'spine') return;
                    const { width, height } = plan.jacket.faces[activeFace];
                    add({
                      ...defaultPosition(activeFace),
                      face: activeFace,
                      kind: 'panel',
                      toolhead: 2,
                      outlineToolhead: 3,
                      widthMm: Math.floor(width * 0.8),
                      heightMm: Math.floor(height * 0.5),
                      radiusMm: 6,
                      outlineMm: 2,
                    });
                  }}
                >
                  {t('bookBox.jacket.panel')}
                </Button>
                {BOOK_MARKS.map((kind) => (
                  <Button
                    key={kind}
                    size="sm"
                    variant="secondary"
                    disabled={!canAdd}
                    onClick={() =>
                      add({
                        ...defaultPosition(activeFace),
                        kind,
                        toolhead: 4,
                        scale: kind === 'rule' ? 55 : 100,
                      })
                    }
                  >
                    {t(DECORATION_LABELS[kind])}
                  </Button>
                ))}
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!canAdd}
                  onClick={() => svgInput.current?.click()}
                >
                  {t('bookBox.jacket.chooseSvg')}
                </Button>
                <input
                  ref={svgInput}
                  type="file"
                  accept=".svg,image/svg+xml"
                  className="hidden"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    if (file) void readSvg(file);
                  }}
                />
                {pendingArt && (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={!displayMeasurer || !presetFits || processingArt}
                    onClick={() => setConfirmPreset(true)}
                  >
                    {t('bookBox.jacket.illustrated')}
                  </Button>
                )}
                {pendingArt && (
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={!canAdd || processingArt}
                    onClick={() => void importArt()}
                  >
                    {t('bookBox.jacket.placeSvg', { face: t(FACE_LABELS[activeFace]) })}
                  </Button>
                )}
              </div>
              {pendingArt && (
                <Checkbox
                  label={t('bookBox.jacket.makePrintable')}
                  checked={repairArt}
                  onChange={setRepairArt}
                />
              )}
              {pendingArt && !presetFits && (
                <p className="text-label text-content-secondary">
                  {t('bookBox.jacket.presetSize')}
                </p>
              )}
              {processingArt && <p role="status">{t('bookBox.jacket.processingArt')}</p>}
              {retryLarger && (
                <Button variant="secondary" onClick={retryLarger}>
                  {t('bookBox.jacket.largerArt')}
                </Button>
              )}
              {artChange && (
                <p role="status" className="text-label text-content-secondary">
                  {describeRepair(artChange)}
                </p>
              )}
              {svgError && (
                <p role="alert" className="text-label text-warning">
                  {svgError === 'bookBox.jacket.limit'
                    ? t('bookBox.jacket.limit', { count: BOOK_DECORATION_LIMIT })
                    : t(svgError)}
                </p>
              )}
              {!canAdd && svgError !== 'bookBox.jacket.limit' && (
                <p className="text-label text-content-secondary">
                  {t('bookBox.jacket.limit', { count: BOOK_DECORATION_LIMIT })}
                </p>
              )}
              <div className="flex flex-wrap gap-2 border-t border-stroke-subtle pt-3">
                <Button
                  size="sm"
                  variant="secondary"
                  aria-pressed={bands !== null}
                  onClick={() =>
                    updateBook({ jacket: { ...book.jacket, bands: bands === null ? 4 : null } })
                  }
                >
                  {t('bookBox.jacket.bands')}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  aria-pressed={pageTexture}
                  onClick={() =>
                    updateBook({ jacket: { ...book.jacket, pageTexture: !pageTexture } })
                  }
                >
                  {t('bookBox.jacket.pages')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    updateBook(bookTemplate(book, 'classic'));
                    setSelected(null);
                  }}
                >
                  {t('bookBox.jacket.classic')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    updateBook(bookTemplate(book, 'modern'));
                    setSelected(null);
                  }}
                >
                  {t('bookBox.jacket.modern')}
                </Button>
              </div>
            </div>

            <div className="space-y-3">
              <Select
                size="sm"
                aria-label={t('bookBox.jacket.layer')}
                value={selected ?? ''}
                options={[
                  { id: '', name: t('bookBox.jacket.layer') },
                  ...[...BOOK_TEXT_ROLES, ...decorations.map((_, i) => bookDecorationRole(i))].map(
                    (role) => {
                      const index = bookDecorationIndex(role);
                      const label = t(bookRoleLabel(role, book));
                      return { id: role, name: index === null ? label : `${label} ${index + 1}` };
                    }
                  ),
                ]}
                onValueChange={(value) => {
                  if (!value) {
                    setSelected(null);
                    return;
                  }
                  const role = BOOK_TEXT_ROLES.find((key) => key === value);
                  if (role) choose(role, book.text[role].placement?.face ?? BOOK_INLAY_HOSTS[role]);
                  else {
                    const at = decorations.findIndex((_, i) => bookDecorationRole(i) === value);
                    if (at >= 0) choose(bookDecorationRole(at), decorations[at].face);
                  }
                }}
              />
              {placement && (
                <>
                  <Select
                    size="sm"
                    value={placement.face}
                    aria-label={t('bookBox.jacket.face')}
                    options={BOOK_FACES.filter(
                      (face) => item?.kind !== 'panel' || face !== 'spine'
                    ).map((face) => ({ id: face, name: t(FACE_LABELS[face]) }))}
                    onValueChange={(value) => {
                      const face = BOOK_FACES.find((candidate) => candidate === value);
                      if (face) position({ face });
                    }}
                  />
                  {letter && (
                    <>
                      <Input
                        size="sm"
                        fullWidth
                        value={letter.text}
                        aria-label={t('bookBox.jacket.text')}
                        maxLength={BOOK_TEXT_MAX_LENGTH}
                        onChange={(event) => updateLetter({ text: event.target.value })}
                      />
                      <Select
                        size="sm"
                        value={letter.font ?? BOOK_INLAY_FONT}
                        aria-label={t('binDesigner.type.font')}
                        options={BOOK_FONTS.map((font) => ({
                          id: font,
                          name: t(`binDesigner.type.font.${font}`),
                        }))}
                        onValueChange={(value) => {
                          const font = BOOK_FONTS.find((candidate) => candidate === value);
                          if (font) updateLetter({ font });
                        }}
                      />
                      <StepperField
                        touchTarget
                        size="sm"
                        fullWidth
                        unit="mm"
                        step={0.5}
                        inputDecimals={1}
                        label={t('bookBox.inlay.capHeight')}
                        aria-label={t('bookBox.inlay.capHeight')}
                        min={BOOK_INLAY_MIN_CAP_HEIGHT_MM}
                        max={BOOK_TEXT_CAP_RANGE.max}
                        value={letter.capHeightMm}
                        onChange={(capHeightMm) => updateLetter({ capHeightMm })}
                        onStep={(delta) =>
                          updateLetter({
                            capHeightMm: Math.max(
                              BOOK_INLAY_MIN_CAP_HEIGHT_MM,
                              Math.min(BOOK_TEXT_CAP_RANGE.max, letter.capHeightMm + delta * 0.5)
                            ),
                          })
                        }
                      />
                    </>
                  )}
                  {item?.kind === 'panel' &&
                    index !== null &&
                    PANEL_FIELDS.map(([key, label, min]) => {
                      const max =
                        key === 'radiusMm' || key === 'outlineMm'
                          ? BOOK_ART_MAX_MM / 2
                          : BOOK_ART_MAX_MM;
                      const change = (value: number) =>
                        updateDecoration(index, {
                          ...item,
                          [key]: Math.max(min, Math.min(max, value)),
                        });
                      return (
                        <StepperField
                          key={key}
                          touchTarget
                          size="sm"
                          fullWidth
                          unit="mm"
                          label={t(label)}
                          aria-label={t(label)}
                          min={min}
                          max={max}
                          value={item[key]}
                          onChange={change}
                          onStep={(delta) => change(item[key] + delta)}
                        />
                      );
                    })}
                  {item && item.kind !== 'text' && item.kind !== 'panel' && index !== null && (
                    <StepperField
                      touchTarget
                      size="sm"
                      fullWidth
                      unit={item.kind === 'art' ? 'mm' : '%'}
                      label={t('bookBox.jacket.size')}
                      aria-label={t('bookBox.jacket.size')}
                      min={item.kind === 'art' ? 1 : 15}
                      max={item.kind === 'art' ? BOOK_ART_MAX_MM : 100}
                      value={item.kind === 'art' ? item.sizeMm : item.scale}
                      onChange={(value) =>
                        updateDecoration(
                          index,
                          item.kind === 'art'
                            ? { ...item, sizeMm: value }
                            : { ...item, scale: value }
                        )
                      }
                      onStep={(delta) =>
                        updateDecoration(
                          index,
                          item.kind === 'art'
                            ? {
                                ...item,
                                sizeMm: Math.max(1, Math.min(BOOK_ART_MAX_MM, item.sizeMm + delta)),
                              }
                            : { ...item, scale: Math.max(15, Math.min(100, item.scale + delta)) }
                        )
                      }
                    />
                  )}
                  {selected && selectedIssue && (
                    <p role="alert" className="text-label text-warning">
                      {bookIssueMessage(t, selected, selectedIssue, book)}
                    </p>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    {axisField('x')}
                    {axisField('y')}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <Button size="sm" variant="ghost" onClick={() => position({ x: 0 })}>
                      {t('bookBox.jacket.left')}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => position({ x: 50, y: 50 })}>
                      {t('bookBox.jacket.center')}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => position({ x: 100 })}>
                      {t('bookBox.jacket.right')}
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      aria-pressed={placement.turn === 90}
                      onClick={() => position({ turn: placement.turn === 0 ? 90 : 0 })}
                    >
                      {t('bookBox.jacket.rotate')}
                    </Button>
                    {index !== null && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          updateBook({
                            jacket: {
                              ...book.jacket,
                              decorations: decorations.filter((_, i) => i !== index),
                            },
                          });
                          setSelected(null);
                        }}
                      >
                        {t('bookBox.jacket.remove')}
                      </Button>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </Dialog.Body>
        <Dialog.Footer>
          <Button touchTarget onClick={onClose}>
            {t('common.done')}
          </Button>
        </Dialog.Footer>
      </Dialog.Root>
      {reviewRepair && (
        <BookArtworkRepairDialog
          reviewRepair={reviewRepair}
          summary={describeRepair(reviewRepair.report)}
          onClose={() => setReviewRepair(null)}
          onDisable={() => {
            setRepairArt(false);
            setReviewRepair(null);
          }}
        />
      )}
      <ConfirmDialog
        isOpen={confirmPreset}
        title={t('bookBox.jacket.illustrated')}
        message={t('bookBox.jacket.confirmPreset')}
        confirmText={t('common.apply')}
        cancelText={t('common.cancel')}
        onConfirm={() => void applyIllustratedCover()}
        onCancel={() => setConfirmPreset(false)}
      />
    </>
  );
}
