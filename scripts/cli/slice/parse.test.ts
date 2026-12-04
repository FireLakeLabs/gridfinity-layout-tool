import { describe, expect, it } from 'vitest';
import { parseGcode, parseSlicerReport } from './parse';

describe('parseGcode', () => {
  it('reads Orca summaries and actual feature markers and tool selections', () => {
    const excerpt = `
; total layer number: 40
;TYPE:Custom
T1
T1
;LAYER_CHANGE
;Z:0.25
;TYPE:Prime tower
T2 ; change filament
;TYPE:Support interface
;LAYER_CHANGE
;Z:0.45
G1 Z0.85 ; travel hop
T0
;LAYER_CHANGE
;Z:0.65
;TYPE:Custom
T1 ; select tool for end macro
; filament used [mm] = 1297.79, 1650.50, 324.45, 0.00
; filament used [g] = 3.87, 4.92, 0.97, 0.00
; total filament change = 2
; estimated printing time (normal mode) = 19m 51s
; estimated printing time (silent mode) = 24m
`;
    expect(parseGcode(excerpt)).toEqual({
      estimatedPrintSeconds: 1191,
      filament: [
        { toolhead: 1, grams: 3.87, metres: 1.29779 },
        { toolhead: 2, grams: 4.92, metres: 1.6505 },
        { toolhead: 3, grams: 0.97, metres: 0.32445 },
        { toolhead: 4, grams: 0, metres: 0 },
      ],
      layerCount: 40,
      toolChanges: 2,
      lastToolChangeHeightMm: 0.45,
      supportsGenerated: true,
      primeTowerUsed: true,
    });
  });

  it('counts alternate layer markers and ignores feature settings and initial tool selection', () => {
    expect(
      parseGcode(`
; CHANGE_LAYER
; Z_HEIGHT: 0.25
T0
; FEATURE: Outer wall
; CHANGE_LAYER
; Z_HEIGHT: 0.45
T0
; enable_support = 1
; enable_prime_tower = 1
; filament used [mm] = 1250
`)
    ).toEqual({
      estimatedPrintSeconds: null,
      filament: [{ toolhead: 1, grams: null, metres: 1.25 }],
      layerCount: 2,
      toolChanges: 0,
      lastToolChangeHeightMm: null,
      supportsGenerated: false,
      primeTowerUsed: false,
    });
  });
});

describe('parseSlicerReport', () => {
  it('keeps warnings and distinguishes actual print estimates from slicing runtime', () => {
    const excerpt = `{
      "return_code": 0,
      "error_string": "Success.",
      "sliced_plates": [{"id": 1, "sliced_time": 2, "warning_message": "Floating regions"}],
      "warnings": ["Floating regions", {"message": "Check the overhangs"}]
    }`;
    expect(parseSlicerReport(excerpt)).toEqual({
      plateIds: [1],
      returnCode: 0,
      message: 'Success.',
      warnings: ['Floating regions', 'Check the overhangs'],
    });
  });

  it('preserves the slicer diagnostic and rejects a sidecar without a status', () => {
    expect(
      parseSlicerReport('{"return_code": 13, "error_string": "Object outside the build area"}')
    ).toEqual({
      plateIds: [],
      returnCode: 13,
      message: 'Object outside the build area',
      warnings: [],
    });
    expect(() => parseSlicerReport('{}')).toThrow('return_code');
  });
});
