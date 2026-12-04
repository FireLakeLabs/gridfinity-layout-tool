/** The print beds under the plate view, one a plate, each centred on its plate. */
import { useEffect, useMemo } from 'react';
import { BufferGeometry, Float32BufferAttribute } from 'three';
import { useThreeColors } from '@/shared/hooks/useThemeEffect';
import { bookPlateCentres } from '@/shared/utils/bookMoves';
import { bookPlateFitsBed } from '@/shared/utils/bookPlates';
import type { BookBedSize, BookPlateLayout } from '@/shared/utils/bookPlates';

/** Clear of the printed faces at z = 0, which would otherwise flicker against it. */
const BED_DROP_MM = 0.3;
const OVERSIZE_COLOR = '#e5484d';

interface BookBedsProps {
  readonly layout: BookPlateLayout;
  readonly bed: BookBedSize;
}

export function BookBeds({ layout, bed }: BookBedsProps) {
  const colors = useThreeColors();
  const outline = useMemo(() => {
    const x = bed.x / 2;
    const y = bed.y / 2;
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      'position',
      new Float32BufferAttribute(
        [-x, -y, 0, x, -y, 0, x, -y, 0, x, y, 0, x, y, 0, -x, y, 0, -x, y, 0, -x, -y, 0],
        3
      )
    );
    return geometry;
  }, [bed.x, bed.y]);
  useEffect(() => () => outline.dispose(), [outline]);
  const centres = bookPlateCentres(layout, bed);

  return (
    <>
      {layout.plates.map((plate, index) => {
        const fits = bookPlateFitsBed(plate, bed);
        return (
          <group
            key={plate.placements[0]?.piece ?? centres[index]}
            position={[centres[index], 0, -BED_DROP_MM]}
          >
            <mesh raycast={() => null}>
              <planeGeometry args={[bed.x, bed.y]} />
              <meshStandardMaterial color={colors.workshopBase} roughness={0.9} />
            </mesh>
            <lineSegments geometry={outline} raycast={() => null}>
              <lineBasicMaterial
                color={fits ? colors.lineColor : OVERSIZE_COLOR}
                transparent
                opacity={fits ? colors.lineOpacity : 1}
              />
            </lineSegments>
          </group>
        );
      })}
    </>
  );
}
