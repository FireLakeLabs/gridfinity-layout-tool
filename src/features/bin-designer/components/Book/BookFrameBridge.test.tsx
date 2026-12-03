import { createRef } from 'react';
import type { RefObject } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import { OrthographicCamera, PerspectiveCamera, Vector3 } from 'three';
import type { Camera } from 'three';
import type { OrbitControls } from 'three-stdlib';
import { CAMERA_FOV } from '@/features/bin-designer/components/PreviewCanvas/previewCanvasCamera';
import { distanceToOrthoZoom } from '@/shared/utils/cameraProjection';
import type { BookFraming } from './bookFraming';

const invalidate = vi.fn();
let camera: Camera = new PerspectiveCamera();
vi.mock('@react-three/fiber', () => ({
  useThree: () => ({ camera, invalidate, size: { width: 800, height: 600 } }),
}));
// With motion reduced the fit lands in one step, so there is no frame loop to drive.
vi.mock('@/shared/hooks/usePrefersReducedMotion', () => ({ usePrefersReducedMotion: () => true }));

import { BookFrameBridge } from './BookFrameBridge';

const NEAR: BookFraming = { center: [0, 0, 40], distance: 300 };
const FAR: BookFraming = { center: [-60, 10, 80], distance: 500 };

interface Harness {
  readonly frameRef: RefObject<(() => void) | null>;
  readonly controls: { target: Vector3; update: ReturnType<typeof vi.fn> };
  readonly show: (framing: BookFraming, fitKey: string) => void;
  readonly unmount: () => void;
}

function mount(framing: BookFraming, fitKey: string, withControls: boolean = true): Harness {
  const frameRef = createRef<(() => void) | null>();
  const controls = { target: new Vector3(0, 0, 0), update: vi.fn() };
  const controlsRef = {
    current: withControls ? (controls as unknown as OrbitControls) : null,
  };
  const element = (shown: BookFraming, key: string) => (
    <BookFrameBridge frameRef={frameRef} controlsRef={controlsRef} framing={shown} fitKey={key} />
  );
  const { rerender, unmount } = render(element(framing, fitKey));
  return {
    frameRef,
    controls,
    show: (shown, key) => rerender(element(shown, key)),
    unmount,
  };
}

describe('BookFrameBridge', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    camera = new PerspectiveCamera();
    camera.position.set(0, -200, 0);
  });

  it('lends its fit to the ref while mounted', () => {
    const { frameRef, unmount } = mount(NEAR, 'open');
    expect(frameRef.current).toBeTypeOf('function');
    unmount();
    expect(frameRef.current).toBeNull();
  });

  it('leaves the camera where the user put it until asked', () => {
    const { controls } = mount(NEAR, 'open');
    expect(controls.update).not.toHaveBeenCalled();
    expect(camera.position.toArray()).toEqual([0, -200, 0]);
  });

  it('aims at the middle of the book from the direction already looked from', () => {
    const { frameRef, controls } = mount(FAR, 'open');
    frameRef.current?.();
    expect(controls.target.toArray()).toEqual([-60, 10, 80]);
    // Looking along +Y before, so still along +Y, now from 500 away.
    expect(camera.position.x).toBeCloseTo(-60, 6);
    expect(camera.position.y).toBeCloseTo(10 - 500, 6);
    expect(camera.position.z).toBeCloseTo(80, 6);
    expect(controls.update).toHaveBeenCalled();
    expect(invalidate).toHaveBeenCalled();
  });

  it('refits when the pose or size changes, on the framing that came with it', () => {
    const { controls, show } = mount(NEAR, 'open|2x3x4');
    show(FAR, 'open|2x3x4');
    expect(controls.update).not.toHaveBeenCalled();
    show(FAR, 'plate|2x3x4');
    expect(controls.target.toArray()).toEqual([-60, 10, 80]);
  });

  it('fits on F, but not while typing or with a modifier held', () => {
    const { controls } = mount(FAR, 'open');
    fireEvent.keyDown(window, { key: 'f', ctrlKey: true });
    expect(controls.update).not.toHaveBeenCalled();

    const input = document.createElement('input');
    document.body.appendChild(input);
    fireEvent.keyDown(input, { key: 'f' });
    input.remove();
    expect(controls.update).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: 'F' });
    expect(controls.target.toArray()).toEqual([-60, 10, 80]);
  });

  it('zooms an orthographic camera to hold the same view', () => {
    const ortho = new OrthographicCamera(-400, 400, 300, -300, 0.1, 8000);
    ortho.position.set(0, -200, 0);
    camera = ortho;
    const { frameRef } = mount(FAR, 'open');
    frameRef.current?.();
    expect(ortho.zoom).toBeCloseTo(distanceToOrthoZoom(FAR.distance, CAMERA_FOV, 600), 6);
  });

  it('does nothing before the orbit controls exist', () => {
    const { frameRef } = mount(FAR, 'open', false);
    frameRef.current?.();
    expect(invalidate).not.toHaveBeenCalled();
    expect(camera.position.toArray()).toEqual([0, -200, 0]);
  });
});
