import { beforeAll, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { importSTEP, isValid, unwrap } from 'brepjs';
import { bookItemStructure } from '@/shared/items/book/descriptor';
import { planBookBatch } from '@/shared/utils/bookBatchPlates';
import { initBrepjs } from '../__kernel-tests__/wasmInit';
import { exportBookBatchPlate } from './bookBatchExport';

beforeAll(async () => {
  await initBrepjs();
}, 60_000);

it('exports a composed 3MF, STL and STEP plate with a matching bin', async () => {
  const books = [
    {
      name: 'Workshop',
      structure: bookItemStructure({
        columns: 1,
        rows: 1,
        snapLatch: true,
        closureMagnets: false,
        bins: [
          { id: 'bit', x: 0, y: 0, width: 1, depth: 1, height: 3, label: 'Bits', toolhead: 4 },
        ],
      }),
    },
  ];
  const placements = planBookBatch(books, true)?.[0];
  if (!placements) throw new Error('Missing printable plate');
  expect(placements).toHaveLength(4);
  const archive = unzipSync(
    new Uint8Array(await exportBookBatchPlate({ books, placements, format: '3mf' }))
  );
  const config = strFromU8(archive['Metadata/model_settings.config']);
  expect(config).toContain('Workshop');
  expect(config).toContain('Bits');
  expect(config).toContain('key="extruder" value="4"');
  expect(archive['Metadata/project_settings.config']).toBeUndefined();

  const stl = await exportBookBatchPlate({ books, placements, format: 'stl' });
  expect(stl.byteLength).toBe(new DataView(stl).getUint32(80, true) * 50 + 84);
  expect(stl.byteLength).toBeGreaterThan(1000);

  const step = await exportBookBatchPlate({ books, placements, format: 'step' });
  const solid = unwrap(await importSTEP(new Blob([step])));
  try {
    expect(isValid(solid)).toBe(true);
  } finally {
    solid.delete();
  }
}, 60_000);
