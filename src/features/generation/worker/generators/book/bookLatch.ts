import { draw, fuse, unwrap } from 'brepjs';
import type { DisposalScope, Shape3D, ValidSolid } from 'brepjs';
import type { BookLatchProfile } from '@/shared/utils/bookLatchPlan';

export function buildLatchProfile(
  scope: DisposalScope,
  { points, halfWidth, rootArc }: BookLatchProfile
): Shape3D {
  let pen = draw([...points[0]]);
  for (let i = 1; i < points.length; i++) {
    const point: [number, number] = [...points[i]];
    pen =
      rootArc?.endIndex === i
        ? pen.threePointsArcTo(point, [...rootArc.through])
        : pen.lineTo(point);
  }
  return scope.register(
    pen
      .close()
      .sketchOnPlane('XZ', -halfWidth)
      .extrude(2 * halfWidth)
  );
}

export function addLatchProfile(
  scope: DisposalScope,
  host: Shape3D,
  profile: BookLatchProfile
): Shape3D {
  const prism = buildLatchProfile(scope, profile);
  return scope.register(unwrap(fuse(host as ValidSolid, prism as ValidSolid)));
}
