import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { posix } from 'node:path';
import { rolldown, RolldownMagicString } from 'rolldown';
import type { Plugin } from 'vite';

async function buildFontParser() {
  const require = createRequire(import.meta.url);
  const fromBrepjs = createRequire(require.resolve('brepjs'));
  const build = await rolldown({
    input: fromBrepjs.resolve('opentype.js/dist/opentype.module.js'),
    platform: 'browser',
    plugins: [
      {
        name: 'omit-node-font-filesystem',
        resolveId(id) {
          return id === 'fs' ? '\0browser-fs' : undefined;
        },
        load(id) {
          return id === '\0browser-fs' ? 'export default {};' : undefined;
        },
      },
    ],
  });
  try {
    const { output } = await build.generate({
      format: 'es',
      minify: true,
      comments: { legal: true },
      codeSplitting: false,
    });
    const [chunk] = output;
    if (output.length !== 1 || chunk.imports.length) {
      throw new Error('The shared font parser must be a self-contained module');
    }
    const hash = createHash('sha256').update(chunk.code).digest('hex').slice(0, 12);
    return { fileName: `assets/font-parser-${hash}.js`, source: chunk.code };
  } finally {
    await build.close();
  }
}

// Vite builds workers in a separate graph. Give both graphs the same
// versioned module before hashing their dependent chunks.
export function sharedFontParser() {
  let compiled: ReturnType<typeof buildFontParser> | undefined;
  const parser = () => (compiled ??= buildFontParser());
  return (emit: boolean): Plugin => ({
    name: 'shared-font-parser',
    apply: 'build',
    enforce: 'pre',
    async resolveId(id) {
      if (id !== 'opentype.js') return;
      const { fileName } = await parser();
      return { id: fileName, external: true };
    },
    async renderChunk(code, chunk) {
      if (!compiled) return;
      const { fileName } = await compiled;
      if (!chunk.imports.includes(fileName) && !chunk.dynamicImports.includes(fileName)) return;
      // A chunk-relative URL works under both a configured sub-path and a
      // relative Vite base. The worker and main chunks load the same asset.
      const path = posix.relative(posix.dirname(chunk.fileName), fileName);
      const url = path.startsWith('.') ? path : `./${path}`;
      const rewritten = new RolldownMagicString(code)
        .replaceAll(`"${fileName}"`, `"${url}"`)
        .replaceAll(`'${fileName}'`, `'${url}'`);
      return { code: rewritten.toString(), map: rewritten.generateMap({ hires: 'boundary' }) };
    },
    async generateBundle() {
      if (emit && compiled) this.emitFile({ type: 'asset', ...(await compiled) });
    },
  });
}
