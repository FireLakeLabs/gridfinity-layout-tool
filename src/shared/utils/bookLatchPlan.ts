type Point = readonly [x: number, z: number];

export interface BookLatchProfile {
  readonly points: readonly Point[];
  readonly halfWidth: number;
  readonly rootArc?: { readonly endIndex: number; readonly through: Point };
}

export interface BookLatchPlan {
  readonly spring: BookLatchProfile;
  readonly catchCut: BookLatchProfile;
  readonly lengthMm: number;
  readonly thicknessMm: number;
  readonly rootRadiusMm: number;
  readonly engagementMm: number;
  readonly deflectionMm: number;
  readonly xMax: number;
  readonly zMax: number;
  readonly contactX: number;
}

export function planBookLatch(
  wallX: number,
  coverX: number,
  axisX: number,
  top: number,
  coverThickness: number,
  clearance: number
): BookLatchPlan {
  const reach = coverX - wallX;
  const thicknessMm = 1.35;
  const lengthMm = 19.5;
  const rootRadiusMm = 2.4;
  const inner = reach + clearance;
  const outer = inner + thicknessMm;
  const tooth = 1.46 + clearance - 0.25;
  const toothZ = top - 0.65;
  const rootZ = toothZ - lengthMm;
  const wallPoint = (x: number, z: number): Point => [wallX + x, z];
  const rootPoint = (angle: number): Point =>
    wallPoint(inner - rootRadiusMm * (1 - Math.cos(angle)), rootZ - rootRadiusMm * Math.sin(angle));

  const [arcX, arcZ] = rootPoint(Math.PI / 4);
  const anchor = -0.9;
  const anchorTop = arcZ - (arcX - wallX - anchor);
  const reachAt = (x: number, z: number): Point => [wallX - axisX + x, z];

  // The base prints the tall spring in page-block material. The lid's catch
  // is a rebate in the edge of the existing slab. All growing edges are 45°.
  return {
    spring: {
      halfWidth: 9,
      points: [
        wallPoint(anchor, anchorTop - 2.8),
        wallPoint(outer, anchorTop - 2.8 + outer - anchor),
        wallPoint(outer, top - 0.15),
        wallPoint(tooth + 0.35, top - 0.15),
        wallPoint(tooth, toothZ),
        wallPoint(inner, toothZ - (inner - tooth)),
        wallPoint(inner, rootZ),
        [arcX, arcZ],
        wallPoint(anchor, anchorTop),
      ],
      rootArc: { endIndex: 7, through: rootPoint(Math.PI / 8) },
    },
    catchCut: {
      halfWidth: 10.25,
      points: [
        reachAt(0.75, -0.15),
        reachAt(0.75, 0.65),
        reachAt(reach + 0.3, 0.65 + reach + 0.3 - 0.75),
        reachAt(reach + 0.3, 2.6 - 0.3),
        reachAt(0.9, 2.6 + reach - 0.9),
        reachAt(0.9, coverThickness + 0.15),
        reachAt(reach + 0.8, coverThickness + 0.15),
        reachAt(reach + 0.8, -0.15),
      ],
    },
    lengthMm,
    thicknessMm,
    rootRadiusMm,
    engagementMm: reach - tooth,
    deflectionMm: reach - tooth + 0.1,
    xMax: wallX + outer,
    zMax: top - 0.15,
    contactX: wallX + tooth - 0.15,
  };
}
