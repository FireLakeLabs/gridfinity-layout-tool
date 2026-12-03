/**
 * Sliding dovetail between a part that prints flat and a part that prints
 * upright.
 *
 * The groove is cut into the flat part's top face and runs along Y. The rail
 * stands on the upright part's wall and is extruded along that part's Z, so it
 * has no overhang at all, and the groove's flanks lean in by 30°, which prints
 * unsupported. The rail is always nominal; the clearance lives in the groove.
 *
 * Section coordinates are (across, out): `across` along the joint face and
 * `out` the distance from that face toward the rail's tip.
 */

import type { DisposalScope, Shape3D } from 'brepjs';
import {
  BOOK_DOVETAIL_DEPTH_MM,
  BOOK_DOVETAIL_FLANK_DEG,
  BOOK_DOVETAIL_NECK_WIDTH_MM,
} from '@/shared/constants/bookFit';
import { COPLANAR_MARGIN } from '../generatorConstants';
import { sketch } from '../meshUtils';
import { polygon } from './solids';
import type { Point2 } from './solids';

const FLANK_RAD = (BOOK_DOVETAIL_FLANK_DEG * Math.PI) / 180;
const M = COPLANAR_MARGIN;

/** Half the rail's width at `out` from the joint face, grown square to the flank by `grow`. */
function halfWidthAt(out: number, grow: number): number {
  return BOOK_DOVETAIL_NECK_WIDTH_MM / 2 + grow / Math.sin(FLANK_RAD) + out / Math.tan(FLANK_RAD);
}

export function dovetailTipWidthMm(): number {
  return 2 * halfWidthAt(BOOK_DOVETAIL_DEPTH_MM, 0);
}

/** The rail's section, root first, wound from −across at the root round the tip. */
export function dovetailRailSection(): readonly Point2[] {
  const root = halfWidthAt(0, 0);
  const tip = halfWidthAt(BOOK_DOVETAIL_DEPTH_MM, 0);
  return [
    [-root, 0],
    [-tip, BOOK_DOVETAIL_DEPTH_MM],
    [tip, BOOK_DOVETAIL_DEPTH_MM],
    [root, 0],
  ];
}

export interface DovetailGrooveSpec {
  /** X of the groove's centre line. */
  readonly centerX: number;
  /** Z of the face the groove is cut into. */
  readonly topZ: number;
  /** The groove's run along Y. Give the host's own ends for a groove open at both. */
  readonly yLo: number;
  readonly yHi: number;
  /** Gap left round the rail, measured square to each surface. */
  readonly clearanceMm: number;
}

/**
 * Cutter for a groove. It passes `yLo`, `yHi` and the top face by
 * `COPLANAR_MARGIN`, so cut it from a host whose faces lie on those planes.
 */
export function buildDovetailGrooveCutter(scope: DisposalScope, spec: DovetailGrooveSpec): Shape3D {
  const { centerX, topZ, yLo, yHi, clearanceMm } = spec;
  if (!(clearanceMm >= 0)) throw new Error(`dovetail: clearance ${clearanceMm} is negative`);
  if (!(yHi > yLo)) throw new Error('dovetail: the groove has no length');
  const floorOut = BOOK_DOVETAIL_DEPTH_MM + clearanceMm;
  const mouth = halfWidthAt(-M, clearanceMm);
  const floor = halfWidthAt(floorOut, clearanceMm);
  if (!(mouth > 0)) throw new Error('dovetail: the neck is too narrow to cut');
  const section = polygon([
    [centerX - floor, topZ - floorOut],
    [centerX + floor, topZ - floorOut],
    [centerX + mouth, topZ + M],
    [centerX - mouth, topZ + M],
  ]);
  // An XZ sketch at origin o extrudes over y from −o − length to −o.
  return scope.register(sketch(section, 'XZ', -(yHi + M)).extrude(yHi - yLo + 2 * M));
}

/** How deep a groove at this clearance goes, for a host that has to keep a floor under it. */
export function dovetailGrooveDepthMm(clearanceMm: number): number {
  return BOOK_DOVETAIL_DEPTH_MM + clearanceMm;
}
