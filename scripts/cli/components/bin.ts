import { readFile } from 'node:fs/promises';
import { overhangExpansion } from '@/shared/utils/overhang';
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
  async describe() {
    return {
      kind: 'bin',
      schema: readSchema(BIN_DESIGN_SCHEMA_FILE),
      examples: { minimal: JSON.parse(await readFile(example, 'utf8')) as unknown },
      scope: 'Renders and exports the bin body. Companion parts require the web app.',
    };
  },
  async load(raw) {
    const { parseDesignJSON } = await import('@/features/bin-designer/utils/designJson');
    const { binDesign } = createValidators();
    if (!binDesign(raw)) {
      throw new UserError(
        (binDesign.errors ?? []).map((error) => ({
          path: error.instancePath || '/',
          message: formatError(error),
        }))
      );
    }
    const { design, errors } = parseDesignJSON(JSON.stringify(raw), (key, vars) =>
      (en[key] ?? key).replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? ''))
    );
    if (!design) throw new UserError(errors.map((message) => ({ path: '/params', message })));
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
                sizeMm: { ...sizeMm, z: dim.lipTopZ },
                bedMm: bed,
                fits,
                warnings: [
                  'Outputs cover the bin body only. Use the app for companion parts or split exports.',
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
                            color: '#6c84a0',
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
                    'Gridfinity bin',
                    {},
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
