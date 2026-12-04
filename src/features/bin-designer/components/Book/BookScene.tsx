/**
 * The book box in 3D. Each rigid group of bodies sits under one transform,
 * set from `bookGroupMove`, so a pose is three matrices and the meshes never
 * change. The lid eases to its angle; the plates and the lift cut straight
 * over.
 */
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { Group } from 'three';
import type { OrbitControls as OrbitControlsType } from 'three-stdlib';
import { GradientBackground } from '@/shared/components/preview/GradientBackground';
import { CameraRig, type Projection } from '@/shared/components/preview/CameraRig';
import { FootprintGrid } from '@/shared/components/preview/FootprintGrid';
import {
  CAMERA_FOV,
  SceneLighting,
} from '@/features/bin-designer/components/PreviewCanvas/previewCanvasCamera';
import { useBookViewStore } from '@/features/bin-designer/store/bookView';
import { ISOMETRIC_DIRECTION } from '@/features/bin-designer/utils/cameraFraming';
import { usePrefersReducedMotion } from '@/shared/hooks/usePrefersReducedMotion';
import { listBookBodies } from '@/shared/utils/bookBodies';
import { bookGroupMove, bookPlateCentres } from '@/shared/utils/bookMoves';
import type { BookMove, BookView } from '@/shared/utils/bookMoves';
import type { BookPlan } from '@/shared/utils/bookPlan';
import { planFilledBookPlates } from '@/shared/utils/bookBinPlates';
import { lazyWithRetry, namedExport } from '@/shared/utils/lazyWithRetry';
import type { BookBedSize } from '@/shared/utils/bookPlates';
import { bookViewBounds } from '@/shared/utils/bookView';
import { InvalidateBridge } from '../Workshop/WorkshopSceneBridges';
import { BookBeds } from './BookBeds';
import { BookBodyMesh } from './BookBodyMesh';
import { BookFrameBridge } from './BookFrameBridge';
import { BOOK_RIGID_GROUPS, frameBookBounds, poseBookGroup, stepLidSwing } from './bookFraming';
import { useBookParts } from './useBookParts';

const BookBinMeshes = lazyWithRetry(() =>
  import('./BookBinMeshes/BookBinMeshes').then(namedExport('BookBinMeshes'))
);

interface BookSceneProps {
  readonly plan: BookPlan;
  readonly bed: BookBedSize;
  readonly projection: Projection;
  readonly controlsRef: RefObject<OrbitControlsType | null>;
  readonly invalidateRef: RefObject<(() => void) | null>;
  readonly frameRef: RefObject<(() => void) | null>;
}

function useLidSwing(targetDeg: number): number {
  const reducedMotion = usePrefersReducedMotion();
  const invalidate = useThree((s) => s.invalidate);
  const [shownDeg, setShownDeg] = useState(targetDeg);
  const shownRef = useRef(targetDeg);
  // The canvas draws on demand, so a new target has to ask for the first frame.
  useEffect(() => {
    invalidate();
  }, [targetDeg, invalidate]);
  useFrame((_, delta) => {
    if (shownRef.current === targetDeg) return;
    shownRef.current = stepLidSwing(shownRef.current, targetDeg, delta, reducedMotion);
    setShownDeg(shownRef.current);
    invalidate();
  });
  return shownDeg;
}

function BookGroup({ move, children }: { readonly move: BookMove; readonly children: ReactNode }) {
  const ref = useRef<Group>(null);
  const invalidate = useThree((s) => s.invalidate);
  useLayoutEffect(() => {
    const group = ref.current;
    if (!group) return;
    poseBookGroup(group, move);
    invalidate();
  }, [move, invalidate]);
  return (
    <group ref={ref} matrixAutoUpdate={false}>
      {children}
    </group>
  );
}

export function BookScene({
  plan,
  bed,
  projection,
  controlsRef,
  invalidateRef,
  frameRef,
}: BookSceneProps) {
  const view = useBookViewStore((s) => s.view);
  const { parts } = useBookParts(plan);
  const bodies = useMemo(() => listBookBodies(plan.structure), [plan]);
  const filled = useMemo(() => planFilledBookPlates(plan, bed), [plan, bed]);
  const { view: layout } = filled;
  const onPlates = view.pose === 'plate';

  const swingDeg = useLidSwing(view.pose === 'closed' ? 0 : view.openDeg);
  const moves = useMemo(() => {
    // Closed is open at no angle, which is what lets the lid swing shut.
    const shown: BookView = {
      pose: view.pose === 'closed' ? 'open' : view.pose,
      openDeg: swingDeg,
    };
    return BOOK_RIGID_GROUPS.map((group) => ({
      group,
      move: bookGroupMove(plan, group, shown, layout, bed),
    }));
  }, [plan, view.pose, swingDeg, layout, bed]);

  // Framed on where the lid is going, not on where its swing has got to.
  const framing = useMemo(() => {
    const bounds = bookViewBounds(parts, bodies, (group) =>
      bookGroupMove(plan, group, view, layout, bed)
    );
    if (!onPlates || filled.bins.length === 0) return frameBookBounds(bounds, CAMERA_FOV);
    const centres = bookPlateCentres(layout, bed);
    return frameBookBounds(
      {
        min: [Math.min(bounds.min[0], centres[0] - bed.x / 2), -bed.y / 2, 0],
        max: [
          Math.max(bounds.max[0], centres[centres.length - 1] + bed.x / 2),
          bed.y / 2,
          Math.max(bounds.max[2], plan.z.binTop - plan.z.pocketFloor),
        ],
      },
      CAMERA_FOV
    );
  }, [parts, bodies, plan, view, layout, bed, onPlates, filled.bins.length]);
  const [initial] = useState(() => ({
    target: framing.center,
    position: [
      framing.center[0] + ISOMETRIC_DIRECTION.x * framing.distance,
      framing.center[1] + ISOMETRIC_DIRECTION.y * framing.distance,
      framing.center[2] + ISOMETRIC_DIRECTION.z * framing.distance,
    ] as const,
  }));
  const { columns, rows, heightUnits } = plan.structure;
  const fitKey = `${view.pose}|${columns}x${rows}x${heightUnits}|${onPlates ? `${layout.plates.length}@${bed.x}x${bed.y}` : ''}`;

  return (
    <>
      <CameraRig
        projection={projection}
        initialPosition={initial.position}
        target={initial.target}
        far={8000}
      />
      <GradientBackground />
      <SceneLighting />
      {onPlates ? (
        <BookBeds layout={layout} bed={bed} />
      ) : (
        <FootprintGrid width={columns} depth={rows} />
      )}
      {moves.map(({ group, move }) => (
        <BookGroup key={group} move={move}>
          {bodies.map((body, index) =>
            body.group === group && parts[index] ? (
              <BookBodyMesh
                key={body.role}
                part={parts[index]}
                color={plan.structure.colors[body.toolhead]}
              />
            ) : null
          )}
        </BookGroup>
      ))}
      {plan.structure.bins.length > 0 && (
        <Suspense fallback={null}>
          <BookBinMeshes plan={plan} filled={filled} bed={bed} view={view.pose} />
        </Suspense>
      )}
      <InvalidateBridge invalidateRef={invalidateRef} />
      <BookFrameBridge
        frameRef={frameRef}
        controlsRef={controlsRef}
        framing={framing}
        fitKey={fitKey}
      />
      <OrbitControls
        ref={controlsRef}
        makeDefault
        enableDamping
        dampingFactor={0.12}
        minDistance={30}
        maxDistance={3000}
        maxPolarAngle={Math.PI * 0.85}
        target={initial.target}
      />
    </>
  );
}
