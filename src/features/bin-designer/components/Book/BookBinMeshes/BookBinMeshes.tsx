import { useEffect, useMemo, useState } from 'react';
import { useThree } from '@react-three/fiber';
import { useTranslation } from '@/i18n';
import { useToastStore } from '@/core/store/toast';
import { GenerationBridge, getActiveKernel } from '@/shared/generation/bridge';
import { bookBinPosition, bookBinSizeKey, matchingBookBin } from '@/shared/utils/bookBinParams';
import { invalidBookBins } from '@/shared/utils/bookBins';
import type { BookBin } from '@/shared/types/book';
import { useLatestRef } from '@/shared/hooks/useLatestRef';
import type { BookPartMesh } from '@/shared/utils/bookMesh';
import type { BookPlan } from '@/shared/utils/bookPlan';
import type { FilledBookPlates } from '@/shared/utils/bookBinPlates';
import { bookPlateCentres } from '@/shared/utils/bookMoves';
import type { BookBedSize } from '@/shared/utils/bookPlates';
import { BookBodyMesh } from '../BookBodyMesh';

interface BinPose {
  readonly bin: BookBin;
  readonly position: [number, number, number];
  readonly turn: number;
}

interface Props {
  readonly plan: BookPlan;
  readonly filled: FilledBookPlates;
  readonly bed: BookBedSize;
  readonly view: 'closed' | 'open' | 'exploded' | 'plate';
}

export function BookBinMeshes({ plan, filled, bed, view }: Props) {
  const t = useTranslation();
  const addToast = useToastStore((s) => s.addToast);
  const invalidate = useThree((s) => s.invalidate);
  const [result, setResult] = useState<{ key: string; parts: Map<string, BookPartMesh> }>();
  const valid = useMemo(() => {
    const invalid = invalidBookBins(plan.structure);
    return plan.structure.bins.filter(({ id }) => !invalid.has(id));
  }, [plan]);
  const params = useMemo(
    () => new Map(valid.map((bin) => [bookBinSizeKey(bin), matchingBookBin(plan, bin)])),
    [plan, valid]
  );
  const key = useMemo(
    () => JSON.stringify([...params].sort(([a], [b]) => a.localeCompare(b))),
    [params]
  );
  const latest = useLatestRef(params);

  useEffect(() => {
    const params = latest.current;
    if (params.size === 0) return;
    // Preview generation on the book's bridge would cancel the shell request.
    const bridge = new GenerationBridge(getActiveKernel());
    const controller = new AbortController();
    async function generate(): Promise<void> {
      await bridge.init();
      const parts = new Map<string, BookPartMesh>();
      for (const [id, paramsForBin] of params) {
        controller.signal.throwIfAborted();
        const part = await bridge.generateImmediate(paramsForBin);
        parts.set(id, part.mesh);
        controller.signal.throwIfAborted();
        setResult({ key, parts: new Map(parts) });
      }
    }
    void generate().catch(() => {
      if (!controller.signal.aborted) addToast(t('bookBox.inside.previewFailed'), 'error');
    });
    return () => {
      controller.abort();
      bridge.destroy();
    };
  }, [key, latest, addToast, t]);

  useEffect(() => invalidate(), [invalidate, result, plan, view, filled]);
  if (view === 'closed' || result?.key !== key) return null;
  const centres = bookPlateCentres(filled.view, bed);
  const poses: BinPose[] =
    view === 'plate'
      ? filled.bins.flatMap(({ placements }, i) =>
          placements.map(({ bin, x, y, quarterTurns }) => ({
            bin,
            position: [centres[filled.shell.plates.length + i] + x, y, 0],
            turn: (quarterTurns * Math.PI) / 2,
          }))
        )
      : valid.map((bin) => ({ bin, position: bookBinPosition(plan, bin), turn: 0 }));

  return poses.map(({ bin, position, turn }) => {
    const part = result.parts.get(bookBinSizeKey(bin));
    return (
      part && (
        <group key={bin.id} position={position} rotation={[0, 0, turn]}>
          <BookBodyMesh part={part} color={plan.structure.colors[bin.toolhead]} />
        </group>
      )
    );
  });
}
