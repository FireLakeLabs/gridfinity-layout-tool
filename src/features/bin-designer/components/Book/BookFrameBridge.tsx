/**
 * Fit the camera to the book: tween the orbit target to the middle of what
 * is shown and the eye to a distance that holds it, keeping the direction the
 * user is looking from. Runs on demand (the view bar, the F key) and whenever
 * `fitKey` changes, which is how a new pose or size comes back into view.
 */
import { useCallback, useEffect, useRef } from 'react';
import type { RefObject } from 'react';
import { useThree } from '@react-three/fiber';
import { OrthographicCamera, Vector3 } from 'three';
import type { OrbitControls as OrbitControlsType } from 'three-stdlib';
import { CAMERA_FOV } from '@/features/bin-designer/components/PreviewCanvas/previewCanvasCamera';
import { usePrefersReducedMotion } from '@/shared/hooks/usePrefersReducedMotion';
import { distanceToOrthoZoom } from '@/shared/utils/cameraProjection';
import type { BookFraming } from './bookFraming';

const FRAME_MS = 350;

interface BookFrameBridgeProps {
  readonly frameRef: RefObject<(() => void) | null>;
  readonly controlsRef: RefObject<OrbitControlsType | null>;
  readonly framing: BookFraming;
  readonly fitKey: string;
}

function typingInField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable;
}

export function BookFrameBridge({ frameRef, controlsRef, framing, fitKey }: BookFrameBridgeProps) {
  const { camera, invalidate, size } = useThree();
  const reducedMotion = usePrefersReducedMotion();
  const animRef = useRef<number | null>(null);
  const framingRef = useRef(framing);
  useEffect(() => {
    framingRef.current = framing;
  }, [framing]);

  const frame = useCallback((): void => {
    const controls = controlsRef.current;
    if (!controls) return;
    const { center, distance } = framingRef.current;
    const endTarget = new Vector3(center[0], center[1], center[2]);
    const direction = camera.position.clone().sub(controls.target).normalize();
    const endPosition = direction.multiplyScalar(distance).add(endTarget);
    const startPosition = camera.position.clone();
    const startTarget = controls.target.clone();
    const ortho = camera instanceof OrthographicCamera ? camera : null;
    const startZoom = ortho?.zoom ?? 1;
    const endZoom =
      ortho && size.height > 0 ? distanceToOrthoZoom(distance, CAMERA_FOV, size.height) : 1;
    const duration = reducedMotion ? 0 : FRAME_MS;
    const startTime = performance.now();
    if (animRef.current !== null) cancelAnimationFrame(animRef.current);
    const step = (): void => {
      const progress = duration === 0 ? 1 : Math.min((performance.now() - startTime) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      camera.position.lerpVectors(startPosition, endPosition, eased);
      controls.target.lerpVectors(startTarget, endTarget, eased);
      if (ortho) {
        ortho.zoom = startZoom + (endZoom - startZoom) * eased;
        ortho.updateProjectionMatrix();
      }
      controls.update();
      invalidate();
      animRef.current = progress < 1 ? requestAnimationFrame(step) : null;
    };
    step();
  }, [camera, controlsRef, invalidate, reducedMotion, size.height]);

  useEffect(() => {
    frameRef.current = frame;
    return () => {
      frameRef.current = null;
    };
  }, [frame, frameRef]);

  const fittedKeyRef = useRef(fitKey);
  useEffect(() => {
    if (fittedKeyRef.current === fitKey) return;
    fittedKeyRef.current = fitKey;
    frame();
  }, [fitKey, frame]);

  useEffect(() => {
    const down = (e: KeyboardEvent): void => {
      if (e.key !== 'f' && e.key !== 'F') return;
      if (e.ctrlKey || e.metaKey || e.altKey || typingInField(e.target)) return;
      e.preventDefault();
      frame();
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, [frame]);

  useEffect(
    () => () => {
      if (animRef.current !== null) cancelAnimationFrame(animRef.current);
    },
    []
  );
  return null;
}
