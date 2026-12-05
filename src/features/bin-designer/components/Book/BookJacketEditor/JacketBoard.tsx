import { useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { Button } from '@/design-system';
import { useTranslation } from '@/i18n';
import { BOOK_FACES } from '@/shared/types/bookJacket';
import type { BookArtPoint, BookFace } from '@/shared/types/bookJacket';
import { artBounds } from '@/shared/utils/bookArt';
import {
  bookDecorationRole,
  bookInkToolhead,
  isBookOutline,
  bookDecorationIndex,
} from '@/shared/utils/bookBodies';
import { bookTypeImage } from '@/shared/utils/bookInlays';
import type { BookInlay, BookInkRole, BookInlayIssue } from '@/shared/utils/bookInlays';
import { BOOK_JACKET_MARGIN_MM } from '@/shared/utils/bookJacketPlan';
import type { BookPlan } from '@/shared/utils/bookPlan';
import { clamp } from '@/shared/utils/math';
import type { TypeMeasurer } from '@/shared/utils/typePlan';
import { FACE_LABELS } from './labels';

const GAP = 2;
const snap = (value: number) => clamp(Math.round(value / 5) * 5, 0, 100);

function ringPath(points: readonly BookArtPoint[]) {
  return `M${points.map(({ x, y }) => `${x} ${y}`).join('L')}Z`;
}

function inkSize(ink: BookInlay) {
  if (ink.kind === 'shape') {
    const regions = ink.panelOuter ? [ink.panelOuter] : ink.regions;
    const { xMin, xMax, yMin, yMax } = artBounds(regions.flatMap(({ outer }) => outer));
    return [xMax - xMin, yMax - yMin] as const;
  }
  const { minX, minY, maxX, maxY } = ink.type;
  return ink.turn ? ([maxY - minY, maxX - minX] as const) : ([maxX - minX, maxY - minY] as const);
}

interface BoardProps {
  readonly plan: BookPlan;
  readonly inks: readonly BookInlay[];
  readonly issues: Readonly<Partial<Record<BookInkRole, BookInlayIssue>>>;
  readonly measurer: TypeMeasurer | null;
  readonly selected: BookInkRole | null;
  readonly activeFace: BookFace;
  readonly onSelect: (ink: BookInlay) => void;
  readonly onFace: (face: BookFace) => void;
  readonly onMove: (ink: BookInlay, x: number, y: number) => void;
}

interface Drag {
  readonly pointer: number;
  readonly ink: BookInlay;
  readonly start: BookArtPoint;
  readonly scale: number;
  readonly width: number;
  readonly height: number;
}

export function JacketBoard({
  plan,
  inks,
  issues,
  measurer,
  selected,
  activeFace,
  onSelect,
  onFace,
  onMove,
}: BoardProps) {
  const t = useTranslation();
  const [offset, setOffset] = useState<BookArtPoint | null>(null);
  const drag = useRef<Drag | null>(null);
  const { faces } = plan.jacket;
  const widths = BOOK_FACES.map((face) => faces[face].outer.xMax - faces[face].outer.xMin);
  const surfaces = BOOK_FACES.map((face, index) => ({
    face,
    spec: faces[face],
    width: widths[index],
    x: widths.slice(0, index).reduce((total, width) => total + width + GAP, 0),
  }));
  const boardWidth = widths.reduce((total, width) => total + width, GAP * (widths.length - 1));
  const height = faces.spine.outer.yMax - faces.spine.outer.yMin;
  const startDrag = (event: PointerEvent<SVGGElement>, ink: BookInlay) => {
    if (ink.role === 'bands' || !event.isPrimary || event.button !== 0) return;
    const matrix = event.currentTarget.getScreenCTM();
    if (!matrix) return;
    const [width, height] = inkSize(ink);
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      pointer: event.pointerId,
      ink,
      start: { x: event.clientX, y: event.clientY },
      scale: matrix.a,
      width,
      height,
    };
    const index = bookDecorationIndex(ink.role);
    onSelect(
      index !== null && isBookOutline(ink.role) ? { ...ink, role: bookDecorationRole(index) } : ink
    );
  };
  const move = (event: PointerEvent<SVGGElement>, commit: boolean) => {
    const current = drag.current;
    if (!current || current.pointer !== event.pointerId) return;
    const face = faces[current.ink.face];
    const fit = (original: number, travel: number, size: number, delta: number) => {
      if (travel <= 0) return 50;
      return snap((100 * (original + delta / current.scale - size / 2)) / travel);
    };
    const x = fit(
      current.ink.center.x,
      face.width - current.width,
      current.width,
      event.clientX - current.start.x
    );
    const y = fit(
      current.ink.center.y,
      face.height - current.height,
      current.height,
      event.clientY - current.start.y
    );
    if (commit) {
      drag.current = null;
      setOffset(null);
      if (Math.hypot(event.clientX - current.start.x, event.clientY - current.start.y) >= 2)
        onMove(current.ink, x, y);
      return;
    }
    setOffset({
      x: current.width / 2 + (x / 100) * (face.width - current.width) - current.ink.center.x,
      y: current.height / 2 + (y / 100) * (face.height - current.height) - current.ink.center.y,
    });
  };
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="grid grid-cols-3 gap-1">
        {surfaces.map(({ face }) => (
          <Button
            size="sm"
            variant="ghost"
            key={face}
            type="button"
            aria-pressed={activeFace === face}
            onClick={() => onFace(face)}
            className="min-w-0 rounded-md border border-stroke-subtle px-1 py-1.5 text-label aria-pressed:border-accent aria-pressed:text-accent"
          >
            {t(FACE_LABELS[face])}
          </Button>
        ))}
      </div>
      <svg
        viewBox={`-1 -1 ${boardWidth + 2} ${height + 2}`}
        className="max-h-[54vh] w-full"
        role="img"
        aria-label={t('bookBox.jacket.board')}
      >
        {surfaces.map(({ face, spec, width, x }) => (
          <g key={face} transform={`translate(${x - spec.outer.xMin} ${-spec.outer.yMin})`}>
            <rect
              x={spec.outer.xMin}
              y={spec.outer.yMin}
              width={width}
              height={height}
              rx={face === 'spine' ? 0.8 : plan.cornerRadiusMm}
              fill={plan.structure.colors[plan.structure.toolheads[face]]}
              onClick={() => onFace(face)}
            />
            <rect
              width={spec.width}
              height={spec.height}
              fill="none"
              stroke="white"
              strokeOpacity=".75"
              strokeDasharray="3 2"
              vectorEffect="non-scaling-stroke"
              pointerEvents="none"
            />
            {spec.keepouts.map(({ xMin, xMax, yMin, yMax }) => (
              <rect
                key={yMin}
                x={xMin}
                y={yMin}
                width={xMax - xMin}
                height={yMax - yMin}
                className="fill-black/25"
                pointerEvents="none"
              />
            ))}
            {face === 'spine' &&
              plan.jacket.bands.map(({ keepout }, index) => (
                <rect
                  key={index}
                  y={keepout.yMin}
                  width={spec.width}
                  height={keepout.yMax - keepout.yMin}
                  className="fill-black/25"
                  pointerEvents="none"
                />
              ))}
            {inks
              .filter((ink) => ink.face === face)
              .map((ink) => {
                const index = bookDecorationIndex(ink.role);
                const matches =
                  selected === ink.role ||
                  (index !== null &&
                    isBookOutline(ink.role) &&
                    selected === bookDecorationRole(index));
                const isDragging =
                  (matches || (ink.panelHost !== undefined && selected === ink.panelHost)) &&
                  offset !== null;
                const path =
                  ink.kind === 'shape'
                    ? {
                        d: (ink.panelOuter ? [ink.panelOuter] : ink.regions)
                          .flatMap(({ outer, holes }) => [outer, ...holes])
                          .map(ringPath)
                          .join(''),
                        transform: undefined,
                      }
                    : measurer && bookTypeImage(ink, measurer);
                if (!path) return null;
                return (
                  <g
                    key={ink.role}
                    className={ink.role === 'bands' ? undefined : 'cursor-grab touch-none'}
                    transform={isDragging ? `translate(${offset.x} ${offset.y})` : undefined}
                    onPointerDown={(event) => startDrag(event, ink)}
                    onPointerMove={(event) => move(event, false)}
                    onPointerUp={(event) => move(event, true)}
                    onPointerCancel={() => {
                      drag.current = null;
                      setOffset(null);
                    }}
                  >
                    <path
                      d={path.d}
                      transform={path.transform}
                      fill={
                        issues[ink.role] === 'panelToolhead'
                          ? 'none'
                          : plan.structure.colors[bookInkToolhead(plan.structure, ink.role) ?? 4]
                      }
                      fillRule={ink.kind === 'shape' ? 'evenodd' : 'nonzero'}
                      className={
                        issues[ink.role] ? 'stroke-warning' : matches ? 'stroke-white' : undefined
                      }
                      strokeWidth={1}
                      vectorEffect="non-scaling-stroke"
                      paintOrder="stroke"
                    />
                  </g>
                );
              })}
          </g>
        ))}
      </svg>
      <p className="text-label text-content-secondary">
        {t('bookBox.jacket.safeArea', { margin: BOOK_JACKET_MARGIN_MM })}
      </p>
    </div>
  );
}
