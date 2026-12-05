export interface FilamentUsage {
  /** One-based, as in the Book box design. */
  readonly toolhead: number;
  readonly grams: number | null;
  readonly metres: number | null;
}

export interface GcodeFacts {
  readonly estimatedPrintSeconds: number | null;
  readonly filament: readonly FilamentUsage[];
  readonly layerCount: number | null;
  readonly toolChanges: number;
  readonly lastToolChangeHeightMm: number | null;
  readonly supportsGenerated: boolean;
  readonly primeTowerUsed: boolean;
}

function numeric(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) return null;
  const result = Number(trimmed);
  return Number.isFinite(result) ? result : null;
}

function duration(value: string): number | null {
  if (!/^(?:\d+\s*[dhms]\s*)+$/.test(value)) return null;
  const seconds = { d: 86400, h: 3600, m: 60, s: 1 } as const;
  let total = 0;
  for (const [, count, unit] of value.matchAll(/(\d+)\s*([dhms])/g)) {
    total += Number(count) * seconds[unit as keyof typeof seconds];
  }
  return Number.isFinite(total) ? total : null;
}

export function parseGcode(gcode: string): GcodeFacts {
  let estimatedPrintSeconds = null;
  let layerCount = null;
  let layerMarkers = 0;
  let millimetres: (number | null)[] = [];
  let grams: (number | null)[] = [];
  let supportsGenerated = false;
  let primeTowerUsed = false;
  let layerHeight: number | null = null;
  let customGcode = false;
  let activeTool: string | undefined;
  let observedChanges = 0;
  let reportedChanges: number | null = null;
  let lastToolChangeHeightMm = null;

  for (const raw of gcode.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line.startsWith(';')) {
      const tool = /^T(\d+)\s*(?:;.*)?$/i.exec(line)?.[1];
      if (tool === undefined || activeTool === tool) continue;
      if (activeTool !== undefined && layerHeight !== null && !customGcode) {
        observedChanges++;
        lastToolChangeHeightMm = layerHeight;
      }
      activeTool = tool;
      continue;
    }

    const comment = line.slice(1).trim();
    if (comment === 'LAYER_CHANGE' || comment === 'CHANGE_LAYER') {
      layerMarkers++;
      customGcode = false;
    }
    const feature = /^(?:TYPE|FEATURE):\s*(.+)$/i.exec(comment)?.[1];
    if (feature) {
      customGcode = feature.toLowerCase() === 'custom';
      supportsGenerated ||= /^support(?:\s|$)/i.test(feature);
      primeTowerUsed ||= /^(?:prime|wipe) tower$/i.test(feature);
    }

    const field = /^([^:=]+?)\s*[:=]\s*(.+)$/.exec(comment);
    if (!field) continue;
    const [, name, value] = field;
    switch (name.toLowerCase()) {
      case 'z':
      case 'z_height':
        layerHeight = numeric(value);
        break;
      case 'estimated printing time (normal mode)':
      case 'total estimated time':
        estimatedPrintSeconds = duration(value) ?? estimatedPrintSeconds;
        break;
      case 'filament used [mm]':
        millimetres = value.split(',').map(numeric);
        break;
      case 'filament used [g]':
        grams = value.split(',').map(numeric);
        break;
      case 'total layer number':
      case 'total layers count':
        layerCount = numeric(value);
        break;
      case 'total filament change':
        reportedChanges = numeric(value);
        break;
    }
  }

  const toolChanges = reportedChanges ?? observedChanges;
  return {
    estimatedPrintSeconds,
    filament: Array.from({ length: Math.max(grams.length, millimetres.length) }, (_, index) => {
      const length = millimetres[index] ?? null;
      return {
        toolhead: index + 1,
        grams: grams[index] ?? null,
        metres: length === null ? null : length / 1000,
      };
    }),
    layerCount: layerCount ?? (layerMarkers || null),
    toolChanges,
    lastToolChangeHeightMm: toolChanges > 0 ? lastToolChangeHeightMm : null,
    supportsGenerated,
    primeTowerUsed,
  };
}

export interface SlicerReport {
  readonly plateIds: readonly number[];
  readonly returnCode: number;
  readonly message: string | null;
  readonly warnings: readonly string[];
}

function record(input: unknown): Record<string, unknown> {
  return typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {};
}

export function parseSlicerReport(source: string): SlicerReport {
  const data = record(JSON.parse(source) as unknown);
  if (typeof data.return_code !== 'number' || !Number.isInteger(data.return_code)) {
    throw new Error('Invalid slicer result.json: missing integer return_code');
  }
  const warnings = new Set<string>();
  function addWarning(value: unknown): void {
    if (Array.isArray(value)) {
      value.forEach(addWarning);
      return;
    }
    const message = typeof value === 'string' ? value : record(value).message;
    if (typeof message === 'string' && message.trim()) warnings.add(message.trim());
  }
  addWarning(data.warnings);
  if (Array.isArray(data.sliced_plates)) {
    for (const plate of data.sliced_plates) addWarning(record(plate).warning_message);
  }
  return {
    plateIds: Array.isArray(data.sliced_plates)
      ? data.sliced_plates.flatMap((plate: unknown) => {
          const { id } = record(plate);
          return typeof id === 'number' ? [id] : [];
        })
      : [],
    returnCode: data.return_code,
    message: typeof data.error_string === 'string' ? data.error_string.trim() || null : null,
    warnings: [...warnings],
  };
}
