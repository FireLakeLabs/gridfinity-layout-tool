import { build3MFMultiPartBuffer } from '../../../export/threemfMultiPart';
import { exportBookFitKit } from './fitKit';
import type { BookFitKitKind } from './fitKitTypes';

export const BOOK_FIT_KIT_FONTS = ['jetbrains-mono', 'atkinson', 'atkinson-bold'] as const;
const KINDS: readonly BookFitKitKind[] = ['mechanical', 'color'];

export function buildBookFitKitFiles(): Record<string, Uint8Array> {
  return Object.fromEntries(
    KINDS.map((kind) => {
      const kit = exportBookFitKit(kind);
      return [
        `${kit.fileName}.3mf`,
        build3MFMultiPartBuffer(kit.pieces, {
          name: `Book Fit Kit, ${kind}`,
          firstLayerOrder: kit.firstLayerOrder,
        }),
      ];
    })
  );
}
