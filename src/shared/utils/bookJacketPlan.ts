import { BOOK_HINGE_LEAF_EDGE_MM } from '@/shared/constants/bookFit';
import type { BookArtPoint, BookFace } from '@/shared/types/bookJacket';
import type { BookPlan, BookRect } from './bookPlan';

export const BOOK_JACKET_MARGIN_MM = 4;
const BAND_WIDTH = 2.4;
const BAND_RELIEF = 0.7;
const BAND_LAND = 0.65;
const PAGE_RELIEF = 0.32;
const PAGE_PITCH = 1.8;

type Dimensions = Pick<
  BookPlan,
  'structure' | 'cover' | 'coverLeafMm' | 'spineSpanMm' | 'hinge' | 'pageBlock' | 'z' | 'magnets'
>;

export interface JacketFacePlan {
  /** The jacket's safe area starts at (0, 0), with Y increasing toward the tail. */
  readonly width: number;
  readonly height: number;
  readonly printOrigin: BookArtPoint;
  readonly sign: 1 | -1;
  readonly outer: BookRect;
  readonly keepouts: readonly BookRect[];
}

export interface BookJacketPlan {
  readonly faces: Record<BookFace, JacketFacePlan>;
  readonly bands: readonly { readonly ink: BookRect; readonly keepout: BookRect }[];
  readonly bandRelief: number;
  readonly pages: {
    readonly levels: readonly number[];
    readonly depth: number;
    readonly xStart: number;
  };
}

export function resolveBookJacketPlan(plan: Dimensions): BookJacketPlan {
  const inset = BOOK_JACKET_MARGIN_MM;
  const hingeInset = BOOK_HINGE_LEAF_EDGE_MM + inset;
  const length = plan.cover.yMax - plan.cover.yMin;
  const coverWidth = plan.coverLeafMm - hingeInset - inset;
  const spineWidth = plan.spineSpanMm - 2 * hingeInset;
  const height = length - 2 * inset;
  const top = plan.cover.yMin + inset;
  const magnetRadius = plan.magnets.boreDiameterMm / 2;
  const magnetKeepouts = plan.magnets.centers.map((center) => {
    const x = center.x - plan.hinge.axisX - hingeInset;
    const y = -center.y - top;
    return {
      xMin: x - magnetRadius,
      xMax: Math.min(coverWidth, x + magnetRadius),
      yMin: Math.max(0, y - magnetRadius),
      yMax: Math.min(height, y + magnetRadius),
    };
  });
  const faces: Record<BookFace, JacketFacePlan> = {
    backCover: {
      width: coverWidth,
      height,
      printOrigin: { x: plan.cover.xMax - inset, y: -top },
      sign: -1,
      keepouts: [],
      outer: {
        xMin: -inset,
        xMax: coverWidth + hingeInset + plan.hinge.axisX - plan.cover.xMin,
        yMin: -inset,
        yMax: height + inset,
      },
    },
    frontCover: {
      width: coverWidth,
      height,
      printOrigin: { x: hingeInset, y: top },
      sign: 1,
      keepouts: magnetKeepouts,
      outer: {
        xMin: plan.cover.xMin - plan.hinge.axisX - hingeInset,
        xMax: coverWidth + inset,
        yMin: -inset,
        yMax: height + inset,
      },
    },
    spine: {
      width: spineWidth,
      height,
      printOrigin: { x: -plan.spineSpanMm + hingeInset, y: top },
      sign: 1,
      keepouts: [],
      outer: {
        xMin: -hingeInset - plan.hinge.axisX + plan.cover.xMin,
        xMax: spineWidth + hingeInset + plan.hinge.axisX - plan.cover.xMin,
        yMin: -inset,
        yMax: height + inset,
      },
    },
  };
  const bands =
    plan.structure.jacket.bands === null
      ? []
      : [2, height - 2].map((y) => {
          const ink = {
            xMin: 0,
            xMax: spineWidth,
            yMin: y - BAND_WIDTH / 2,
            yMax: y + BAND_WIDTH / 2,
          };
          return {
            ink,
            keepout: {
              ...ink,
              yMin: ink.yMin - 2 * BAND_RELIEF - BAND_LAND,
              yMax: ink.yMax + 2 * BAND_RELIEF + BAND_LAND,
            },
          };
        });
  const levels: number[] = [];
  if (plan.structure.jacket.pageTexture) {
    const boreDepth = plan.magnets.centers.length ? plan.magnets.pocketDepthMm : 0;
    const topLevel = plan.z.wallTop - Math.max(PAGE_PITCH, boreDepth + PAGE_RELIEF);
    for (let z = plan.z.gridTop + PAGE_PITCH; z <= topLevel; z += PAGE_PITCH) {
      levels.push(z);
    }
  }
  return {
    faces,
    bands,
    bandRelief: BAND_RELIEF,
    pages: { levels, depth: PAGE_RELIEF, xStart: plan.pageBlock.xMin + BOOK_HINGE_LEAF_EDGE_MM },
  };
}

export function jacketToPrint(face: JacketFacePlan, point: BookArtPoint): BookArtPoint {
  return {
    x: face.printOrigin.x + face.sign * point.x,
    y: face.printOrigin.y + face.sign * point.y,
  };
}
