import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { BufferGeometry } from 'three';
import { listBookBodies } from '@/shared/utils/bookBodies';
import { splitBookMesh } from '@/shared/utils/bookMesh';
import { resolveBookPlan } from '@/shared/utils/bookPlan';
import { buildBookProxyMesh } from '@/shared/utils/bookProxy';

const useMeshGeometryMock = vi.fn();
vi.mock('@/shared/components/preview/useMeshGeometry', () => ({
  useMeshGeometry: (...args: unknown[]) => useMeshGeometryMock(...args),
}));
vi.mock('@/shared/hooks/useThemeEffect', () => ({
  useThreeColors: () => ({ lineColor: '#202020', lineOpacity: 0.5 }),
}));

import { BookBodyMesh } from './BookBodyMesh';

const plan = resolveBookPlan();
const [backCover] =
  splitBookMesh(buildBookProxyMesh(plan), listBookBodies(plan.structure).length) ?? [];

describe('BookBodyMesh', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('asks for the body to be shaded with its own normals and edged from its triangles', () => {
    useMeshGeometryMock.mockReturnValue({ geometry: null, edgesGeometry: null });
    render(<BookBodyMesh part={backCover} color="#3d5a80" />);
    expect(useMeshGeometryMock).toHaveBeenCalledWith({
      vertices: backCover.vertices,
      normals: backCover.normals,
      indices: backCover.indices,
      edgeVertices: null,
      exactNormals: true,
    });
  });

  it('draws nothing until the geometry is built', () => {
    useMeshGeometryMock.mockReturnValue({ geometry: null, edgesGeometry: null });
    const { container } = render(<BookBodyMesh part={backCover} color="#3d5a80" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('draws the body in its colour, with its edges once they are known', () => {
    useMeshGeometryMock.mockReturnValue({ geometry: new BufferGeometry(), edgesGeometry: null });
    const { container, rerender } = render(<BookBodyMesh part={backCover} color="#3d5a80" />);
    expect(container.querySelector('meshstandardmaterial')?.getAttribute('color')).toBe('#3d5a80');
    expect(container.querySelector('linesegments')).toBeNull();

    useMeshGeometryMock.mockReturnValue({
      geometry: new BufferGeometry(),
      edgesGeometry: new BufferGeometry(),
    });
    rerender(<BookBodyMesh part={backCover} color="#3d5a80" />);
    expect(container.querySelector('linebasicmaterial')?.getAttribute('color')).toBe('#202020');
  });
});
