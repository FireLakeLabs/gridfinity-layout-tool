import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type * as FiberModule from '@react-three/fiber';
import { useLayoutStore } from '@/core/store/layout';
import type * as CameraModule from '@/features/bin-designer/components/PreviewCanvas/previewCanvasCamera';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { useBookViewStore } from '@/features/bin-designer/store/bookView';
import type * as ThumbnailModule from '@/features/bin-designer/utils/thumbnail';
import { DEFAULT_BOOK_VIEW } from '@/shared/utils/bookMoves';
import { resolveBookPlan } from '@/shared/utils/bookPlan';
import { bookViewFramingBoxMm } from '@/shared/utils/bookView';
import type * as WebGLModule from '@/shared/webgl';
import { resetAllStores } from '@/test/testUtils';

// jsdom has no WebGL: the canvas is stood in for, and what is under test is
// the chrome around it.
vi.mock('@react-three/fiber', async (importOriginal) => ({
  ...(await importOriginal<typeof FiberModule>()),
  Canvas: ({
    onCreated,
  }: {
    onCreated?: (state: { gl: { domElement: HTMLCanvasElement } }) => void;
  }) => {
    onCreated?.({ gl: { domElement: document.createElement('canvas') } });
    return <div data-testid="r3f-canvas" />;
  },
}));

let webglAvailable = true;
vi.mock('@/shared/webgl', async (importOriginal) => ({
  ...(await importOriginal<typeof WebGLModule>()),
  detectWebGL: () =>
    webglAvailable ? { available: true } : { available: false, reason: 'no-context' },
  WebGLFallback: () => <div data-testid="webgl-fallback" />,
}));

const setPreviewCanvasMock = vi.fn();
const clearPreviewCanvasMock = vi.fn();
vi.mock('@/features/bin-designer/utils/thumbnail', async (importOriginal) => ({
  ...(await importOriginal<typeof ThumbnailModule>()),
  setPreviewCanvas: (...args: unknown[]) => setPreviewCanvasMock(...args),
  clearPreviewCanvas: (...args: unknown[]) => clearPreviewCanvasMock(...args),
}));

const setCameraPresetMock = vi.fn();
const presetTransitionArgs = vi.fn();
vi.mock(
  '@/features/bin-designer/components/PreviewCanvas/previewCanvasCamera',
  async (importOriginal) => ({
    ...(await importOriginal<typeof CameraModule>()),
    usePresetTransition: (...args: unknown[]) => {
      presetTransitionArgs(...args);
      return setCameraPresetMock;
    },
  })
);

import { BookCanvas } from './BookCanvas';

const BED = { x: 270, y: 270 };

function setGeneration(patch: Partial<ReturnType<typeof useDesignerStore.getState>['generation']>) {
  act(() => {
    useDesignerStore.setState((state) => ({ generation: { ...state.generation, ...patch } }));
  });
}

describe('BookCanvas', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    webglAvailable = true;
    resetAllStores();
    useLayoutStore.getState().setPrintBedSize(BED.x, BED.y);
    useDesignerStore.setState(useDesignerStore.getInitialState());
    useBookViewStore.setState({ view: DEFAULT_BOOK_VIEW });
    useDesignerStore.getState().newDesign('book');
  });

  it('draws nothing for a bin', () => {
    useDesignerStore.getState().newDesign('bin');
    const { container } = render(<BookCanvas />);
    expect(container).toBeEmptyDOMElement();
  });

  it('falls back where WebGL is missing', () => {
    webglAvailable = false;
    render(<BookCanvas />);
    expect(screen.getByTestId('webgl-fallback')).toBeInTheDocument();
    expect(screen.queryByTestId('r3f-canvas')).toBeNull();
  });

  it('lends its canvas to the thumbnail capture and takes it back', () => {
    const { unmount } = render(<BookCanvas />);
    expect(setPreviewCanvasMock).toHaveBeenCalledWith(expect.any(HTMLCanvasElement));
    unmount();
    expect(clearPreviewCanvasMock).toHaveBeenCalledTimes(1);
  });

  it('says the exact shape is on its way while boxes stand in', () => {
    setGeneration({ status: 'generating' });
    render(<BookCanvas />);
    expect(screen.getByRole('status')).toHaveTextContent('Building the exact shape…');

    setGeneration({ status: 'complete', isDraft: true });
    expect(screen.getByRole('status')).toBeInTheDocument();

    setGeneration({ status: 'complete', isDraft: false });
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('says so when the book cannot be built', () => {
    render(<BookCanvas />);
    setGeneration({
      status: 'error',
      mesh: {
        vertices: null,
        normals: null,
        indices: null,
        edgeVertices: null,
        error: 'Kernel fault',
        timingMs: 0,
      },
    });
    expect(screen.getByRole('alert')).toHaveTextContent('This book could not be built.');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('frames the camera presets on the book as it is posed, in millimetres', () => {
    render(<BookCanvas />);
    const { structure } = useDesignerStore.getState();
    if (structure?.kind !== 'book') throw new Error('The designer does not hold a book');
    const open = bookViewFramingBoxMm(resolveBookPlan(structure), DEFAULT_BOOK_VIEW, BED);
    expect(presetTransitionArgs.mock.lastCall?.slice(2)).toEqual([
      open.width,
      open.depth,
      open.height,
      1,
      1,
    ]);

    fireEvent.click(screen.getByRole('radio', { name: 'Closed' }));
    const closed = bookViewFramingBoxMm(
      resolveBookPlan(structure),
      { pose: 'closed', openDeg: DEFAULT_BOOK_VIEW.openDeg },
      BED
    );
    expect(closed.height).toBeLessThan(open.height);
    expect(presetTransitionArgs.mock.lastCall?.slice(2, 5)).toEqual([
      closed.width,
      closed.depth,
      closed.height,
    ]);
  });

  it('drives the camera from the view bar', () => {
    render(<BookCanvas />);
    fireEvent.click(screen.getByRole('button', { name: 'Top' }));
    expect(setCameraPresetMock).toHaveBeenCalledWith('top');
    fireEvent.click(screen.getByRole('button', { name: 'Persp' }));
    expect(screen.getByRole('button', { name: 'Ortho' })).toBeInTheDocument();
  });
});
