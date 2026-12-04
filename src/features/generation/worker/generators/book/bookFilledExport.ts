import { clone, compound, exportSTEP, mesh, rotate, translate, unwrap, withScope } from 'brepjs';
import type { DisposalScope, Shape3D } from 'brepjs';
import { zipSync } from 'fflate';
import type { ExportFormat } from '@/features/generation/bridge/types';
import type { BookBin } from '@/shared/types/book';
import { planFilledBookPlates } from '@/shared/utils/bookBinPlates';
import { BOOK_U1_BED, bookBinSizeKey, matchingBookBin } from '@/shared/utils/bookBinParams';
import { bookFileStem } from '@/shared/utils/bookBodies';
import type { BookBedSize } from '@/shared/utils/bookPlates';
import type { BookPlan } from '@/shared/utils/bookPlan';
import { buildBaseplateSTL } from '../baseplateSTL';
import { generateBin, getLastSolid } from '../binGenerator';
import { buildBookBox, disposeBookBox, fuseBookPiece } from './bookBox';

export function placeBookSolid(
  scope: DisposalScope,
  solid: Shape3D,
  { x, y, quarterTurns }: { x: number; y: number; quarterTurns: 0 | 1 }
): Shape3D {
  const turned = quarterTurns
    ? scope.register(rotate(solid, 90, { at: [0, 0, 0], axis: [0, 0, 1] }))
    : solid;
  return scope.register(translate(turned, [x, y, 0]));
}

export async function exportFilledBook(
  plan: BookPlan,
  format: ExportFormat,
  tolerance: number,
  angularTolerance: number,
  bed: BookBedSize = BOOK_U1_BED
): Promise<{ data: ArrayBuffer; fileName: string }> {
  const layout = planFilledBookPlates(plan, bed);
  if (!layout.view.fits) {
    throw new Error('The book or its bins do not fit the selected plates');
  }
  const stem = bookFileStem(plan.structure);
  const box = buildBookBox(plan, true);
  try {
    const files = withScope((scope) => {
      const cache = new Map<string, Shape3D>();
      function binSolid(bin: BookBin): Shape3D {
        const key = bookBinSizeKey(bin);
        const found = cache.get(key);
        if (found) return found;
        generateBin(matchingBookBin(plan, bin), undefined, true);
        const last = getLastSolid();
        if (!last) throw new Error('Missing generated book bin');
        const solid = scope.register(unwrap(clone(last)));
        cache.set(key, solid);
        return solid;
      }
      function plateFile(parts: Shape3D[], name: string): Promise<ArrayBuffer> | ArrayBuffer {
        const plate = scope.register(compound(parts));
        return format === 'step'
          ? unwrap(exportSTEP(plate)).arrayBuffer()
          : buildBaseplateSTL(mesh(plate, { tolerance, angularTolerance }), name);
      }

      return [
        ...layout.shell.plates.map(({ placements }, i) => {
          const name = `${stem}_plate_${i + 1}`;
          const parts = placements.map((p) =>
            placeBookSolid(scope, scope.register(fuseBookPiece(box.pieces[p.piece])), p)
          );
          return { name, data: plateFile(parts, name) };
        }),
        ...layout.bins.map(({ placements }, i) => {
          const name = `${stem}_bins_${i + 1}`;
          return {
            name,
            data: plateFile(
              placements.map((p) => placeBookSolid(scope, binSolid(p.bin), p)),
              name
            ),
          };
        }),
      ];
    });
    const entries = await Promise.all(
      files.map(
        async ({ name, data }) => [`${name}.${format}`, new Uint8Array(await data)] as const
      )
    );
    const zipped = zipSync(Object.fromEntries(entries), { level: 6 });
    return { data: new Uint8Array(zipped).buffer, fileName: `${stem}_${format}_plates.zip` };
  } finally {
    disposeBookBox(box);
  }
}
