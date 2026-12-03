/**
 * The book box preview: replaces the bin PreviewCanvas while the designer
 * holds a book. Plain boxes show a size change at once and the worker's exact
 * mesh takes over when it lands (see `useBookParts`).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import type { OrbitControls as OrbitControlsType } from 'three-stdlib';
import { useShallow } from 'zustand/react/shallow';
import { Spinner } from '@/design-system';
import { useTranslation } from '@/i18n';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { useBookViewStore } from '@/features/bin-designer/store/bookView';
import { useDesignerKeyboard } from '@/features/bin-designer/hooks/useDesignerKeyboard';
import { useLayoutPrintBed } from '@/features/bin-designer/hooks/useLayoutPrintBed';
import { usePresetTransition } from '@/features/bin-designer/components/PreviewCanvas/previewCanvasCamera';
import { clearPreviewCanvas, setPreviewCanvas } from '@/features/bin-designer/utils/thumbnail';
import type { Projection } from '@/shared/components/preview/CameraRig';
import { SpaceMouseController } from '@/shared/spacemouse/components/SpaceMouseController';
import { resolveBookPlan } from '@/shared/utils/bookPlan';
import { bookViewFramingBoxMm } from '@/shared/utils/bookView';
import {
  detectWebGL,
  WebGLFallback,
  WebGLErrorBoundary,
  WebGLContextLossGuard,
} from '@/shared/webgl';
// Side-effect: must run before the view cube's <Text> mounts under this Canvas.
import '@/shared/webgl/configureTroikaText';
import { WorkshopContextSync, WorkshopViewCube } from '../Workshop/WorkshopCanvas';
import { BookScene } from './BookScene';
import { BookViewBar } from './BookViewBar';

const noop = (): void => undefined;

export function BookCanvas() {
  const t = useTranslation();
  const { structure, building, error } = useDesignerStore(
    useShallow((s) => ({
      structure: s.structure,
      building: s.generation.status === 'generating' || s.generation.isDraft,
      error: s.generation.status === 'error' ? (s.generation.mesh?.error ?? '') : null,
    }))
  );
  const undo = useDesignerStore((s) => s.undo);
  const redo = useDesignerStore((s) => s.redo);
  const view = useBookViewStore((s) => s.view);
  const { printBedSize, printBedDepth } = useLayoutPrintBed();
  const bed = useMemo(
    () => ({ x: printBedSize, y: printBedDepth ?? printBedSize }),
    [printBedSize, printBedDepth]
  );
  const [projection, setProjection] = useState<Projection>('perspective');
  const controlsRef = useRef<OrbitControlsType | null>(null);
  const invalidateRef = useRef<(() => void) | null>(null);
  const frameRef = useRef<(() => void) | null>(null);
  const webgl = detectWebGL();

  const book = structure?.kind === 'book' ? structure : null;
  const plan = useMemo(() => (book ? resolveBookPlan(book) : null), [book]);
  // The presets frame a box about the Z axis, in millimetres here.
  const framed = useMemo(
    () => (plan ? bookViewFramingBoxMm(plan, view, bed) : { width: 100, depth: 100, height: 50 }),
    [plan, view, bed]
  );
  const setCameraPreset = usePresetTransition(
    controlsRef,
    invalidateRef,
    framed.width,
    framed.depth,
    framed.height,
    1,
    1
  );
  const resetView = useCallback(() => setCameraPreset('isometric'), [setCameraPreset]);
  const toggleProjection = useCallback(() => {
    setProjection((p) => (p === 'perspective' ? 'orthographic' : 'perspective'));
  }, []);
  const fit = useCallback(() => frameRef.current?.(), []);
  useEffect(() => () => clearPreviewCanvas(), []);
  // This canvas stands in for the bin preview, which is where the designer's
  // shortcuts are bound. The render-mode ones have nothing to act on here.
  useDesignerKeyboard({
    onCameraPreset: setCameraPreset,
    onResetView: resetView,
    onToggleWireframe: noop,
    onToggleXray: noop,
    onToggleProjection: toggleProjection,
    onUndo: undo,
    onRedo: redo,
  });

  if (!plan) return null;
  if (!webgl.available && webgl.reason) return <WebGLFallback />;

  return (
    <div className="relative h-full w-full" translate="no" data-testid="book-canvas">
      <WebGLErrorBoundary>
        <Canvas
          frameloop="demand"
          gl={{ antialias: true, localClippingEnabled: true, preserveDrawingBuffer: true }}
          onCreated={({ gl }) => setPreviewCanvas(gl.domElement)}
        >
          <WorkshopContextSync />
          <WebGLContextLossGuard />
          <SpaceMouseController />
          <BookScene
            plan={plan}
            bed={bed}
            projection={projection}
            controlsRef={controlsRef}
            invalidateRef={invalidateRef}
            frameRef={frameRef}
          />
          <WorkshopViewCube />
        </Canvas>
      </WebGLErrorBoundary>
      {error !== null ? (
        <div
          role="alert"
          className="absolute left-3 top-3 max-w-sm rounded-lg border border-error/40 bg-surface-elevated/90 px-3 py-2 text-xs text-error shadow-sm backdrop-blur"
        >
          {t('bookBox.preview.failed')}
        </div>
      ) : (
        building && (
          <div
            role="status"
            className="absolute left-3 top-3 flex items-center gap-2 rounded-lg border border-stroke-subtle bg-surface-elevated/90 px-3 py-1.5 text-xs text-content-secondary shadow-sm backdrop-blur"
          >
            <Spinner size="sm" aria-hidden="true" />
            {t('bookBox.preview.refining')}
          </div>
        )
      )}
      <BookViewBar
        onPreset={setCameraPreset}
        onFit={fit}
        projection={projection}
        onProjectionToggle={toggleProjection}
      />
    </div>
  );
}
