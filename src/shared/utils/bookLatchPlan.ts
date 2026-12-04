type Point = readonly [x: number, z: number];

export interface BookLatchProfile {
  readonly points: readonly Point[];
  readonly halfWidth: number;
}

export interface BookLatchPlan {
  readonly spring: BookLatchProfile;
  readonly catch: BookLatchProfile;
  readonly xMax: number;
  readonly zMax: number;
}

export function planBookLatch(
  wallX: number,
  coverX: number,
  axisX: number,
  wallTop: number,
  coverThickness: number,
  clearance: number
): BookLatchPlan {
  const catchReach = 2.05;
  const beamInner = catchReach + clearance;
  const beamOuter = beamInner + 2.2;
  const tooth = 1.42;
  const shoulderZ = coverThickness + 13.8;
  const tipZ = shoulderZ + beamInner - tooth;
  const endZ = tipZ + 1.1 + beamInner - tooth;
  const catchFloor = wallTop + coverThickness - tipZ + clearance - tooth;
  const rootX = coverX - wallX - 1.25;
  const rootZ = 1.1;
  const lidX = wallX - axisX;

  // Both profiles grow outward by at most one millimetre per layer-height
  // millimetre. The flexure unloads as the tooth passes under the catch.
  return {
    spring: {
      halfWidth: 9,
      points: [
        [rootX, rootZ],
        [beamOuter, rootZ + beamOuter - rootX],
        [beamOuter, endZ],
        [beamInner, endZ],
        [tooth, tipZ + 1.1],
        [tooth, tipZ],
        [beamInner, shoulderZ],
        [beamInner, rootZ + beamInner - rootX + 2],
        [rootX, rootZ + 2],
      ].map(([x, z]) => [lidX + x, z]),
    },
    catch: {
      halfWidth: 5,
      points: [
        [wallX - 0.8, catchFloor - 0.8],
        [wallX + catchReach, catchFloor + catchReach],
        [wallX + catchReach, catchFloor + catchReach + 1.5],
        [wallX, catchFloor + 2 * catchReach + 1.5],
        [wallX - 0.8, catchFloor + 2 * catchReach + 1.5],
      ],
    },
    xMax: lidX + beamOuter,
    zMax: endZ,
  };
}
