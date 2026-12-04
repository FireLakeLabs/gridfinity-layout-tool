import { cutAll, unwrap } from 'brepjs';
import type { DisposalScope, Shape3D, ValidSolid } from 'brepjs';
import { jacketToPrint } from '@/shared/utils/bookJacketPlan';
import type { BookPlan } from '@/shared/utils/bookPlan';
import { polygon } from './solids';

const M = 0.08;

export function cutSpineBandRelief(scope: DisposalScope, plan: BookPlan, host: Shape3D): Shape3D {
  const { bands, bandRelief: depth, faces } = plan.jacket;
  if (!bands.length) return host;
  const grooves = bands.flatMap(({ ink, keepout }) => {
    const start = jacketToPrint(faces.spine, { x: ink.xMin, y: ink.yMin });
    const end = jacketToPrint(faces.spine, { x: ink.xMax, y: ink.yMax });
    // A 45° roof and a flat crest allow the spine to retain its bed-face inlay pose.
    return [
      [keepout.yMin + 2 * depth, -1],
      [keepout.yMax - 2 * depth, 1],
    ].map(([edge, side]) => {
      const { y } = jacketToPrint(faces.spine, { x: 0, y: edge });
      return scope.register(
        polygon([
          [y - side * M, -M],
          [y + side * (2 * depth + M), -M],
          [y + side * depth, depth],
        ])
          .sketchOnPlane('YZ', start.x)
          .extrude(end.x - start.x)
      ) as ValidSolid;
    });
  });
  return scope.register(unwrap(cutAll(host as ValidSolid, grooves)));
}

export function cutPageTexture(scope: DisposalScope, plan: BookPlan, host: Shape3D): Shape3D {
  const { depth, levels, xStart } = plan.jacket.pages;
  if (!levels.length) return host;
  const { xMax, yMin, yMax } = plan.pageBlock;
  const cutters = levels.flatMap((z) => {
    // All three cuts overlap at the two fore-edge corners, with no cuts on the spine wall.
    return [
      polygon([
        [xMax + M, z - depth - M],
        [xMax - depth, z],
        [xMax + M, z + depth + M],
      ])
        .sketchOnPlane('XZ', -yMax - M)
        .extrude(yMax - yMin + 2 * M),
      ...[
        [yMin, 1],
        [yMax, -1],
      ].map(([y, side]) =>
        polygon([
          [y - side * M, z - depth - M],
          [y + side * depth, z],
          [y - side * M, z + depth + M],
        ])
          .sketchOnPlane('YZ', xStart)
          .extrude(xMax - xStart + M)
      ),
    ].map((solid) => scope.register(solid) as ValidSolid);
  });
  return scope.register(unwrap(cutAll(host as ValidSolid, cutters)));
}
