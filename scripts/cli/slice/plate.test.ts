import { strToU8, zipSync } from 'fflate';
import { expect, it } from 'vitest';
import { placementMismatches, readPlate } from './plate';

const model = `<model><resources>
<object id="1"><mesh><vertices><vertex x="0" y="0"/><vertex x="4" y="8"/></vertices></mesh></object>
<object id="2"><components><component objectid="1"/></components></object>
</resources><build><item objectid="2" transform="1 0 0 0 1 0 0 0 1 10 20 0"/></build></model>`;

it('reads part overrides without counting the unused parent preset', () => {
  const data = readPlate(
    zipSync({
      '3D/3dmodel.model': strToU8(model),
      'Metadata/model_settings.config': strToU8(`<config><object id="2">
      <metadata key="extruder" value="1"/>
      <part id="1"><metadata key="extruder" value="4"/></part>
      </object><plate></plate></config>`),
    })
  );
  expect(data.toolheads).toEqual([4]);
  expect(
    placementMismatches('EXCLUDE_OBJECT_DEFINE NAME=bin POLYGON=[[10,20],[14,28]]', data)
  ).toEqual([]);
  expect(
    placementMismatches('EXCLUDE_OBJECT_DEFINE NAME=bin POLYGON=[[0,0],[8,4]]', data)
  ).toHaveLength(1);
});

it('rejects multi-plate input and reads painted toolheads', () => {
  const painted = model.replace('<mesh>', '<mesh><triangle paint_color="0C"/>');
  const archive = (sidecar: string) =>
    zipSync({
      '3D/3dmodel.model': strToU8(painted),
      'Metadata/model_settings.config': strToU8(sidecar),
    });
  expect(readPlate(archive('')).toolheads).toEqual([1, 3]);
  expect(() => readPlate(archive('<config><plate></plate><plate></plate></config>'))).toThrow(
    'one 3MF plate'
  );
});
