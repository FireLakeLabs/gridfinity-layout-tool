import { binInterior } from './binInterior';
import { binLabelWarnings } from './binLabels';
import { readFile } from 'node:fs/promises';
import { overhangExpansion } from '@/shared/utils/overhang';
import { estimatePrint } from '@/features/bin-designer/utils/printEstimates';
import { buildThreeMFPrintSettings } from '@/shared/generation/stlTo3mf';
import { DEFAULT_PRINT_SETTINGS } from '@/shared/printSettings';
import type { TFunction } from '@/i18n';
import type { CliIssue } from '../core/result';
import en from '@/i18n/locales/en';
import type { BinParams } from '@/shared/types/bin';
import { collectTextFontFamilies } from '@/shared/utils/textFonts';
import { prepareKernel } from '../core/kernel';
import { UserError, userError } from '../core/result';
import { NAMED_VIEWS } from '../render';
import type { ComponentType } from '../core/component';
import {
  BIN_DESIGN_SCHEMA_FILE,
  createValidators,
  formatError,
  readSchema,
} from '../../schema/loadSchemas';

const marker = 'gridfinity-bin-design';
const example = new URL('../../../docs/schemas/examples/bin-design-minimal.json', import.meta.url);

async function prepareBin(params: BinParams) {
  await prepareKernel([...collectTextFontFamilies(params)]);
  const { prepareMeshImprints } =
    await import('@/features/generation/worker/generators/meshImprint');
  await prepareMeshImprints(params);
}

export const bin: ComponentType = {
  name: 'bin',
  markers: [marker],
  poses: { bin: NAMED_VIEWS['three-quarter-front'] },
  defaultPose: 'bin',
  defaultViews: ['bin', 'top', 'bottom'],
  renderEdges: true,
  async describe(fullSchema) {
    const minimal = JSON.parse(await readFile(example, 'utf8')) as {
      type: string;
      version: string;
      name: string;
      params: Record<string, unknown>;
    };
    return {
      kind: 'bin',
      ...(fullSchema ? { schema: readSchema(BIN_DESIGN_SCHEMA_FILE) } : {}),
      schemaCommand: 'gridfinity describe bin --schema',
      format: { type: marker, version: '1.0', params: 'Bin parameters' },
      parameters: {
        shape: 'width and depth in grid units, height in height units, wallThickness in mm',
        compartments:
          'cols, rows, thickness in mm, and cells in front-to-back row order. Repeat an ID to merge adjacent cells into a rectangle.',
        labels:
          'Enable label, then set compartments.compartmentTexts indexed by cell ID. Use label.textStyle for engraving and sizing.',
      },
      fit: 'validate reports insideMm for the cavity and each bay, with the lip opening, floor spans after wall taper, shelf clearance and marked obstructions.',
      examples: {
        minimal,
        labelled: {
          ...minimal,
          name: 'Divided labels',
          params: {
            ...minimal.params,
            height: 5,
            compartments: {
              cols: 2,
              rows: 1,
              thickness: 1.6,
              cells: [0, 1],
              compartmentTexts: ['M3', 'M4'],
            },
            label: {
              enabled: true,
              support: 'solid',
              depth: 14,
              width: 100,
              alignment: 'center',
              edges: 'back',
              textStyle: { mode: 'engrave', depth: 0.6 },
            },
          },
        },
      },
      scope: 'Renders and exports the bin body. Companion parts require the web app.',
    };
  },
  async load(raw) {
    const { parseDesignJSON } = await import('@/features/bin-designer/utils/designJson');
    const { validateImportedBinParams } =
      await import('@/features/bin-designer/utils/importedParams');
    const { binDesign } = createValidators();
    const schemaIssues: CliIssue[] = binDesign(raw)
      ? []
      : (binDesign.errors ?? []).map((error) => ({
          path: error.instancePath || '/',
          message: formatError(error),
        }));
    const importerIssues: CliIssue[] = [];
    const fields: Partial<Record<string, string>> = {
      'binDesigner.designJson.error.compartmentsCellsLength': '/params/compartments/cells',
    };
    const translate: TFunction = (key, vars) => {
      const message = (en[key] ?? key).replace(/\{(\w+)\}/g, (_, name: string) =>
        String(vars?.[name] ?? '')
      );
      const path = fields[key];
      if (path || schemaIssues.length === 0)
        importerIssues.push({ path: path ?? '/params', message });
      return message;
    };
    if (schemaIssues.length) {
      if (raw && typeof raw === 'object' && 'params' in raw)
        validateImportedBinParams(raw.params, translate);
      throw new UserError([...schemaIssues, ...importerIssues]);
    }
    const { design } = parseDesignJSON(JSON.stringify(raw), translate);
    if (!design) throw new UserError(importerIssues);
    const { name, params } = design;
    return {
      kind: 'bin',
      resultKey: 'bins',
      parts: [
        {
          async inspect(bed) {
            const { deriveDimensions } =
              await import('@/features/generation/worker/generators/pipeline/context');
            const dim = deriveDimensions(params, true);
            const expansion = overhangExpansion(dim.overhang);
            const sizeMm = { x: dim.outerW + expansion.addW, y: dim.outerD + expansion.addD };
            const fits =
              (sizeMm.x <= bed.x && sizeMm.y <= bed.y) || (sizeMm.y <= bed.x && sizeMm.x <= bed.y);
            return {
              facts: {
                name,
                ...binInterior(params, dim),
                sizeMm: { ...sizeMm, z: dim.lipTopZ },
                bedMm: bed,
                fits,
                warnings: [
                  {
                    message:
                      'Outputs cover the bin body only. Use the app for companion parts or split exports.',
                  },
                  ...(await binLabelWarnings(params, dim)),
                ],
              },
              bedIssue: fits
                ? undefined
                : {
                    path: '--bed',
                    message: `The bin body is ${sizeMm.x}x${sizeMm.y} mm and does not fit the ${bed.x}x${bed.y} mm bed in either orientation. Use a larger bed or split it in the app.`,
                  },
              async mesh(options) {
                if (options.draft)
                  userError('Bins support exact geometry only. Omit --draft.', '--draft');
                await prepareBin(params);
                const { generateBin } =
                  await import('@/features/generation/worker/generators/binGenerator');
                const mesh = generateBin(params, undefined, true);
                return {
                  quality: 'exact',
                  cacheHit: false,
                  triangleCount: mesh.indices.length / 3,
                  render: (_pose, view) => [
                    {
                      view,
                      caption: 'Bin body',
                      mesh: {
                        ...mesh,
                        groups: [
                          {
                            name: 'Bin body',
                            color: params.featureColors.body,
                            start: 0,
                            count: mesh.indices.length,
                          },
                        ],
                      },
                    },
                  ],
                };
              },
              async export(format) {
                await prepareBin(params);
                const { exportBin } =
                  await import('@/features/generation/worker/generators/binGenerator');
                const exported = await exportBin(params, format === 'step' ? 'step' : 'stl');
                const triangleCount =
                  format === 'step' ? null : new DataView(exported.data).getUint32(80, true);
                let data = new Uint8Array(exported.data);
                if (format === '3mf') {
                  const { buildSinglePiece3MF } =
                    await import('@/features/bin-designer/utils/binDownloadHelpers');
                  const blob = buildSinglePiece3MF(
                    exported.data,
                    exported.faceGroups,
                    params,
                    name,
                    buildThreeMFPrintSettings(
                      DEFAULT_PRINT_SETTINGS,
                      estimatePrint(params, DEFAULT_PRINT_SETTINGS)
                    ),
                    true
                  );
                  data = new Uint8Array(await blob.arrayBuffer());
                }
                return {
                  cacheHit: null,
                  notices:
                    format === '3mf'
                      ? undefined
                      : ['This file carries no colour. Engraved geometry is retained.'],
                  files: [
                    {
                      fileName: exported.fileName.replace(/\.stl$/, `.${format}`),
                      data,
                      triangleCount,
                      sizeMm,
                    },
                  ],
                };
              },
            };
          },
        },
      ],
    };
  },
};
