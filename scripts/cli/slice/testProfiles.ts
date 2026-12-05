import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function writeTestProfiles(directory: string): Promise<void> {
  // A synthetic machine lets the smoke test run with either Flatpak on a fresh install.
  const printer = 'Gridfinity CLI test printer';
  const profiles = {
    'machine.json': {
      name: printer,
      type: 'machine',
      printer_model: printer,
      printer_technology: 'FFF',
      printable_area: ['0x0', '270x0', '270x270', '0x270'],
      printable_height: '270',
      nozzle_diameter: ['0.4'],
      single_extruder_multi_material: '1',
      gcode_flavor: 'marlin2',
      layer_change_gcode: 'G92 E0',
    },
    'process.json': {
      name: 'Gridfinity CLI test process',
      type: 'process',
      compatible_printers: [printer],
      layer_height: '0.2',
      initial_layer_print_height: '0.25',
      first_layer_height: '0.25',
      enable_support: '0',
    },
    'pla.json': {
      name: 'Gridfinity CLI test PLA',
      type: 'filament',
      compatible_printers: [printer],
      filament_type: ['PLA'],
      filament_diameter: ['1.75'],
      filament_density: ['1.24'],
    },
  };
  for (const [file, profile] of Object.entries(profiles)) {
    await writeFile(join(directory, file), JSON.stringify({ ...profile, from: 'system' }));
  }
}
