/** One body of a book box, in its own frame; the group around it poses it. */
import { useMemo } from 'react';
import { useMeshGeometry } from '@/shared/components/preview/useMeshGeometry';
import { useThreeColors } from '@/shared/hooks/useThemeEffect';
import type { BookPartMesh } from '@/shared/utils/bookMesh';

interface BookBodyMeshProps {
  readonly part: BookPartMesh;
  readonly color: string;
  readonly deriveEdges?: boolean;
  readonly instances?: readonly BookBodyInstance[];
}

export interface BookBodyInstance {
  readonly id: string;
  readonly color: string;
  readonly position: readonly [number, number, number];
  readonly turn: number;
}

export function BookBodyMesh({ part, color, deriveEdges, instances }: BookBodyMeshProps) {
  const colors = useThreeColors();
  const arrays = useMemo(
    () => ({
      vertices: part.vertices,
      normals: part.normals,
      indices: part.indices,
      edgeVertices: null,
      exactNormals: true,
      ...(deriveEdges === undefined ? {} : { deriveEdges }),
    }),
    [part, deriveEdges]
  );
  const { geometry, edgesGeometry } = useMeshGeometry(arrays);
  if (!geometry) return null;
  const surface = (color: string) => (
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
  return instances
    ? instances.map(({ id, color, position, turn }) => (
        <group key={id} position={position} rotation={[0, 0, turn]}>
          {surface(color)}
        </group>
      ))
    : surface(color);
}
