import { fuse, unwrap } from 'brepjs';
import type { DisposalScope, Shape3D, ValidSolid } from 'brepjs';
import type { BookLatchProfile } from '@/shared/utils/bookLatchPlan';
import { polygon } from './solids';

export function buildLatchProfile(
  scope: DisposalScope,
  { points, halfWidth }: BookLatchProfile
): Shape3D {
  return scope.register(
    polygon(points)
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
