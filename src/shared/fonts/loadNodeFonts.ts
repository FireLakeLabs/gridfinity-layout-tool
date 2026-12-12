import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadFont } from 'brepjs';
import { isErr } from '@/core/result';
import { TEXT_FONT_FILES } from './fontFiles';
export { TEXT_FONT_FILES };

const FONT_DIR = resolve(import.meta.dirname, 'assets');

export async function loadNodeFonts(families: readonly string[]): Promise<void> {
  for (const family of families) {
    const file = (TEXT_FONT_FILES as Record<string, string | undefined>)[family];
    if (!file) throw new Error(`No bundled file for font family "${family}"`);
    const buffer = readFileSync(resolve(FONT_DIR, file));
    const result = await loadFont(
      buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength),
      family
    );
    if (isErr(result)) throw new Error(`Font load failed for ${family}: ${result.error.message}`);
  }
}
