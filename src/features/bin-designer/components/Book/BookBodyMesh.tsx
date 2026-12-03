/** One body of a book box, in its own frame; the group around it poses it. */
import { useMemo } from 'react';
import { useMeshGeometry } from '@/shared/components/preview/useMeshGeometry';
import { useThreeColors } from '@/shared/hooks/useThemeEffect';
import type { BookPartMesh } from '@/shared/utils/bookMesh';

interface BookBodyMeshProps {
  readonly part: BookPartMesh;
  readonly color: string;
}

export function BookBodyMesh({ part, color }: BookBodyMeshProps) {
  const colors = useThreeColors();
  const arrays = useMemo(
    () => ({
      vertices: part.vertices,
      normals: part.normals,
      indices: part.indices,
      edgeVertices: null,
      exactNormals: true,
    }),
    [part]
  );
  const { geometry, edgesGeometry } = useMeshGeometry(arrays);
  if (!geometry) return null;
  return (
    <>
      <mesh geometry={geometry}>
        <meshStandardMaterial color={color} roughness={0.6} metalness={0.05} />
      </mesh>
      {edgesGeometry && (
        <lineSegments geometry={edgesGeometry}>
          <lineBasicMaterial color={colors.lineColor} transparent opacity={colors.lineOpacity} />
        </lineSegments>
      )}
    </>
  );
}
