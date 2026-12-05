import { Button, Dialog } from '@/design-system';
import { useTranslation } from '@/i18n';
import type { BookArtRegion } from '@/shared/types/bookJacket';
import type { BookArtRepairReport } from '@/shared/utils/bookArtRepair';

function artPreview(regions: readonly BookArtRegion[]) {
  return regions
    .flatMap(({ outer, holes }) => [outer, ...holes])
    .map((ring) => `M${ring.map(({ x, y }) => `${x} ${y}`).join('L')}Z`)
    .join('');
}

export interface RepairPreview {
  before: BookArtRegion[];
  after: BookArtRegion[];
  report: BookArtRepairReport;
  accept: () => void;
  larger?: () => void;
  fidelityRejected?: boolean;
}

interface BookArtworkRepairDialogProps {
  readonly reviewRepair: RepairPreview;
  readonly summary: string;
  readonly onClose: () => void;
  readonly onDisable: () => void;
}

export function BookArtworkRepairDialog({
  reviewRepair,
  summary,
  onClose,
  onDisable,
}: BookArtworkRepairDialogProps) {
  const t = useTranslation();
  return (
    <Dialog.Root open onClose={onClose}>
      <Dialog.Header title={t('bookBox.jacket.reviewRepair')} />
      <Dialog.Body>
        <div className="grid grid-cols-2 gap-4">
          {[reviewRepair.before, reviewRepair.after].map((regions, i) => (
            <div key={i}>
              <p>{t(i === 0 ? 'bookBox.jacket.artBefore' : 'bookBox.jacket.artAfter')}</p>
              <svg viewBox="0 0 1 1" className="w-full max-h-48" aria-hidden="true">
                <path d={artPreview(regions)} fill="currentColor" fillRule="evenodd" />
              </svg>
            </div>
          ))}
        </div>
        <p>
          {reviewRepair.fidelityRejected
            ? t('bookBox.jacket.rejectedDetails', {
                before: reviewRepair.report.outlinesBefore,
                after: reviewRepair.report.outlinesAfter,
              })
            : summary}
        </p>
        <ul className="mt-2 list-disc ps-5">
          {reviewRepair.report.removed.map(({ kind, shape, hole, xMm, yMm }) => (
            <li key={`${shape}:${hole ?? 0}`}>
              {t(kind === 'hole' ? 'bookBox.jacket.removedHole' : 'bookBox.jacket.removedShape', {
                shape,
                hole: hole ?? 0,
                x: xMm,
                y: yMm,
              })}
            </li>
          ))}
        </ul>
      </Dialog.Body>
      <Dialog.Footer>
        <Button variant="ghost" onClick={onDisable}>
          {t('bookBox.jacket.disableRepair')}
        </Button>
        {reviewRepair.larger && (
          <Button variant="secondary" onClick={reviewRepair.larger}>
            {t('bookBox.jacket.largerArt')}
          </Button>
        )}
        <Button onClick={reviewRepair.accept}>{t('bookBox.jacket.useAnyway')}</Button>
      </Dialog.Footer>
    </Dialog.Root>
  );
}
