/**
 * Canvas chrome for a book box: how it is posed (closed, open at an angle,
 * lifted apart, laid out on the print plates) and the camera controls the
 * other 3D editors carry.
 */
import { Button, SegmentedControl, Slider } from '@/design-system';
import type { SegmentedControlOption } from '@/design-system';
import { useTranslation } from '@/i18n';
import { useBookViewStore } from '@/features/bin-designer/store/bookView';
import type { Projection } from '@/shared/components/preview/CameraRig';
import { BOOK_LID_MAX_OPEN_DEG } from '@/shared/utils/bookMoves';
import type { BookViewPose } from '@/shared/utils/bookMoves';
import type { CameraPreset } from '../preview';

const POSES: ReadonlyArray<{ pose: BookViewPose; labelKey: string; titleKey: string }> = [
  { pose: 'closed', labelKey: 'bookBox.view.closed', titleKey: 'bookBox.view.closedTitle' },
  { pose: 'open', labelKey: 'bookBox.view.open', titleKey: 'bookBox.view.openTitle' },
  { pose: 'exploded', labelKey: 'bookBox.view.exploded', titleKey: 'bookBox.view.explodedTitle' },
  { pose: 'plate', labelKey: 'bookBox.view.plate', titleKey: 'bookBox.view.plateTitle' },
];

const PRESETS: ReadonlyArray<{ preset: CameraPreset; labelKey: string; shortcut: string }> = [
  { preset: 'front', labelKey: 'workshop.view.front', shortcut: '1' },
  { preset: 'side', labelKey: 'workshop.view.side', shortcut: '2' },
  { preset: 'top', labelKey: 'workshop.view.top', shortcut: '3' },
  { preset: 'isometric', labelKey: 'workshop.view.isometric', shortcut: '4' },
];

interface BookViewBarProps {
  readonly onPreset: (preset: CameraPreset) => void;
  readonly onFit: () => void;
  readonly projection: Projection;
  readonly onProjectionToggle: () => void;
}

export function BookViewBar({ onPreset, onFit, projection, onProjectionToggle }: BookViewBarProps) {
  const t = useTranslation();
  const view = useBookViewStore((s) => s.view);
  const setPose = useBookViewStore((s) => s.setPose);
  const setOpenDeg = useBookViewStore((s) => s.setOpenDeg);
  const poseOptions: SegmentedControlOption<BookViewPose>[] = POSES.map(
    ({ pose, labelKey, titleKey }) => ({ value: pose, label: t(labelKey), title: t(titleKey) })
  );
  const swings = view.pose === 'open' || view.pose === 'exploded';

  return (
    <div className="absolute bottom-3 left-3 right-3 flex flex-wrap items-end justify-between gap-2 pointer-coarse:[&_button]:min-h-11">
      <div className="flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-stroke-subtle bg-surface-elevated/90 p-1 shadow-sm backdrop-blur">
        <SegmentedControl
          options={poseOptions}
          value={view.pose}
          onChange={setPose}
          size="sm"
          aria-label={t('bookBox.view.label')}
        />
        {swings && (
          <div className="flex items-center gap-2 pr-2">
            <Slider
              className="w-20 sm:w-28"
              value={view.openDeg}
              onChange={setOpenDeg}
              min={0}
              max={BOOK_LID_MAX_OPEN_DEG}
              step={5}
              aria-label={t('bookBox.view.lidAngle')}
              aria-valuetext={`${view.openDeg}°`}
            />
            <span className="w-9 text-right font-mono text-label text-content-secondary">
              {`${view.openDeg}°`}
            </span>
          </div>
        )}
      </div>
      <div className="flex items-center gap-1 rounded-lg border border-stroke-subtle bg-surface-elevated/90 p-1 shadow-sm backdrop-blur">
        {PRESETS.map(({ preset, labelKey, shortcut }) => (
          <Button
            key={preset}
            variant="ghost"
            size="sm"
            className="px-2 text-label"
            title={`${t(labelKey)} (${shortcut})`}
            onClick={() => onPreset(preset)}
          >
            {t(labelKey)}
          </Button>
        ))}
        <div className="mx-0.5 h-4 w-px bg-stroke-subtle" />
        <Button
          variant="ghost"
          size="sm"
          className="px-2 text-label"
          title={t('bookBox.view.fitTitle')}
          onClick={onFit}
        >
          {t('workshop.view.fit')}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="px-2 text-label"
          title={t('workshop.view.projectionToggle')}
          onClick={onProjectionToggle}
        >
          {projection === 'perspective'
            ? t('workshop.view.perspective')
            : t('workshop.view.orthographic')}
        </Button>
      </div>
    </div>
  );
}
