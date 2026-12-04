import { readdir } from 'node:fs/promises';
import type { ExportLabelPlatesMessage } from '../src/features/generation/bridge/messages';
import type { WorkerResponse } from '../src/features/generation/bridge/responses';
import { DEFAULT_TEXT_STYLE_DEFAULTS } from '../src/features/bin-designer/types/text';
import { test, expect } from './fixtures';

const base = process.env.BOOK_PRODUCTION_BASE;
const outDir = process.env.BOOK_PRODUCTION_OUT_DIR ?? 'dist';

// Use a production build and preview with the same non-root Vite base.
test('generates bin lettering from production worker assets under a sub-path with Labs off', async ({
  page,
  browserName,
  isMobile,
}) => {
  test.skip(!base || browserName !== 'chromium' || isMobile, 'production Chromium smoke');
  if (!base) throw new Error('Missing production base');
  const files = await readdir(`${outDir}/assets`);
  const worker = files.find((file) => /^generation\.worker-.*\.js$/.test(file));
  if (!worker) throw new Error('Missing production generation worker');
  await page.goto(base);

  const options: ExportLabelPlatesMessage['payload']['options'] = {
    textMode: 'deboss',
    textDepthMm: 0.4,
    textDefaults: { ...DEFAULT_TEXT_STYLE_DEFAULTS, font: 'poppins' },
    v1Channels: true,
  };

  const counts = await page.evaluate(
    async ({ url, options }) => {
      const generator = new Worker(url, { type: 'module' });
      try {
        return await new Promise<number[]>((resolve, reject) => {
          const triangles: number[] = [];
          function requestLabel(text: string) {
            const message: ExportLabelPlatesMessage = {
              type: 'EXPORT_LABEL_PLATES',
              payload: {
                plates: [{ widthU: 2, text }],
                options,
                requestId: text || 'blank',
                format: 'stl',
              },
            };
            generator.postMessage(message);
          }
          generator.addEventListener('message', ({ data }: MessageEvent<WorkerResponse>) => {
            if (data.type === 'ERROR') reject(new Error(data.error));
            if (data.type === 'INIT_READY') requestLabel('');
            if (data.type === 'BASEPLATE_EXPORT_RESULT') {
              triangles.push(new DataView(data.data).getUint32(80, true));
              if (triangles.length === 1) requestLabel('M4');
              else resolve(triangles);
            }
          });
          generator.addEventListener('error', (error) => reject(new Error(error.message)));
          generator.postMessage({ type: 'INIT', kernel: 'occt-wasm' });
        });
      } finally {
        generator.terminate();
      }
    },
    { url: `${base}assets/${worker}`, options }
  );

  expect(counts[0]).toBeGreaterThan(0);
  expect(counts[1]).toBeGreaterThan(counts[0]);
});
