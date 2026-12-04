import { expect, it } from 'vitest';
import { profileMismatches } from './profiles';

const machine = {
  name: 'Vendor U1',
  printer_model: 'U1',
  printable_area: ['0x0', '270x0', '270x270', '0x270'],
  printable_height: '270',
  nozzle_diameter: ['0.4', '0.4'],
  gcode_flavor: 'klipper',
};
const process = { name: 'Quality', layer_height: '0.2' };
const profiles = [
  machine,
  process,
  { name: 'PLA', filament_type: ['PLA'] },
  { name: 'PETG', filament_type: ['PETG'] },
];
const expected = [
  'printer_model = U1',
  'printer_settings_id = Vendor U1',
  'print_settings_id = Quality',
  'layer_height = 0.2',
  'gcode_flavor = klipper',
  'nozzle_diameter = 0.4,0.4',
  'printable_area = 0x0,270x0,270x270,0x270',
  'printable_height = 270',
  'filament_type = PLA;PETG',
  'filament_settings_id = "PLA";"PETG"',
];
const block = (lines: readonly string[]) =>
  ['CONFIG_BLOCK_START', ...lines, 'CONFIG_BLOCK_END'].map((line) => `; ${line}`).join('\n');

it('accepts the effective configuration with different materials in toolhead order', () => {
  expect(profileMismatches(block(expected), profiles)).toEqual([]);
});

it.each([
  'printer_model = Generic',
  'print_settings_id = Default',
  'gcode_flavor = marlin',
  'nozzle_diameter = 0.4,0.6',
  'printable_area = 0x0,220x0,220x220,0x220',
  'filament_type = PLA;PLA',
  'filament_settings_id = "PLA"',
])('rejects %s', (line) => {
  const field = line.split(' = ')[0];
  expect(
    profileMismatches(
      block(expected.map((original) => (original.startsWith(field + ' = ') ? line : original))),
      profiles
    )
  ).toEqual([expect.stringContaining(field + ': expected')]);
});
