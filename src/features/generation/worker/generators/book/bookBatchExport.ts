import { clone, compound, exportSTEP, mesh, unwrap, withScope } from 'brepjs';
import { BOOK_U1_BED, matchingBookBin } from '@/shared/utils/bookBinParams';
import { bookFirstLayerEdges, orderBookPlateTools } from '@/shared/utils/bookFirstLayer';
import { getTypeMeasurer } from '../textBuilder';
import { bookInlayFonts, planBookInlays } from '@/shared/utils/bookInlays';
import { resolveBookPlan } from '@/shared/utils/bookPlan';
import type { BookToolhead } from '@/shared/types/book';
import type { ExportBookBatchPlateMessage } from '../../../bridge/messages';
import { build3MFMultiPartBuffer } from '../../../export/threemfMultiPart';
import { ensureFontsLoaded } from '../../wasmInstantiator';
import { buildBaseplateSTL } from '../baseplateSTL';
import { generateBin, getLastSolid } from '../binGenerator';
import { EXPORT_ANGULAR_TOLERANCE_RAD, EXPORT_TOLERANCE } from '../utils/tolerances';
import { buildBookBox, disposeBookBox, fuseBookPiece } from './bookBox';
import type { BookBox } from './bookBox';
import { placeBookSolid } from './bookFilledExport';
import { meshBookBody } from './bookMesh';

export async function exportBookBatchPlate({
  books,
  placements,
  format,
}: Omit<ExportBookBatchPlateMessage['payload'], 'requestId'>): Promise<ArrayBuffer> {
  const color = format === '3mf';
  const active = [...new Set(placements.map(({ book }) => book))];
  const plans = new Map(active.map((index) => [index, resolveBookPlan(books[index].structure)]));
  await ensureFontsLoaded([...new Set(active.flatMap((i) => bookInlayFonts(books[i].structure)))]);
  const inlays = new Map(
    [...plans].map(([index, plan]) => [index, planBookInlays(plan, getTypeMeasurer()).inlays])
  );
  const boxes = new Map<number, BookBox>();
  try {
    return await withScope((scope) => {
      const parts = placements.map((placement) => {
        const plan = plans.get(placement.book);
        if (!plan) throw new Error('Missing batch book');
        if ('bin' in placement) {
          generateBin(matchingBookBin(plan, placement.bin), undefined, true);
          const solid = getLastSolid();
          if (!solid) throw new Error('Missing generated book bin');
          return {
            name: placement.bin.label || books[placement.book].name,
            bodies: [
              {
                name: placement.bin.label || 'Bin',
                solid: scope.register(unwrap(clone(solid))),
                toolhead: placement.bin.toolhead,
              },
            ],
            edges: [],
            placement,
          };
        }
        let box = boxes.get(placement.book);
        if (!box) {
          box = buildBookBox(plan, !color);
          boxes.set(placement.book, box);
        }
        const piece = box.pieces[placement.piece];
        return {
          name: `${books[placement.book].name} · ${piece.name}`,
          bodies: color
            ? piece.bodies
            : [{ name: piece.name, solid: scope.register(fuseBookPiece(piece)), toolhead: 1 }],
          edges: color
            ? bookFirstLayerEdges(plan.structure, [placement.piece], inlays.get(placement.book))
            : [],
          placement,
        };
      });

      if (color) {
        const tools = parts.flatMap(({ bodies }) =>
          bodies.map(({ toolhead }) => toolhead as BookToolhead)
        );
        const pieces = parts.map(({ name, bodies, placement }) => ({
          name,
          parts: bodies.map((body) =>
            meshBookBody({ ...body, solid: placeBookSolid(scope, body.solid, placement) })
          ),
        }));
        const bytes = build3MFMultiPartBuffer(pieces, {
          name: 'Book boxes',
          bedCenter: { x: BOOK_U1_BED.x / 2, y: BOOK_U1_BED.y / 2 },
          firstLayerOrder: orderBookPlateTools(
            parts.flatMap(({ edges }) => edges),
            tools
          ).order,
        });
        return new Uint8Array(bytes).buffer;
      }

      const solid = scope.register(
        compound(
          parts.flatMap(({ bodies, placement }) =>
            bodies.map((body) => placeBookSolid(scope, body.solid, placement))
          )
        )
      );
      return format === 'step'
        ? unwrap(exportSTEP(solid)).arrayBuffer()
        : buildBaseplateSTL(
            mesh(solid, {
              tolerance: EXPORT_TOLERANCE,
              angularTolerance: EXPORT_ANGULAR_TOLERANCE_RAD,
            }),
            'book_boxes'
          );
    });
  } finally {
    for (const box of boxes.values()) disposeBookBox(box);
  }
}
