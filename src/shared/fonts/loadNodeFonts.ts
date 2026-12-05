import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadFont } from 'brepjs';
import { isErr } from '@/core/result';
import type { TextFontFamily } from '@/shared/types/bin';

const FONT_DIR = resolve(import.meta.dirname, 'assets');

export const TEXT_FONT_FILES: Record<TextFontFamily, string> = {
  atkinson: 'AtkinsonHyperlegible-Regular.ttf',
  'lilita-one': 'LilitaOne-Regular.ttf',
  'atkinson-bold': 'AtkinsonHyperlegible-Bold.ttf',
  'jetbrains-mono': 'JetBrainsMono-Regular.ttf',
  'jetbrains-mono-bold': 'JetBrainsMono-Bold.ttf',
  'barlow-condensed': 'BarlowCondensed-SemiBold.ttf',
  poppins: 'Poppins-SemiBold.ttf',
  'allerta-stencil': 'AllertaStencil-Regular.ttf',
  'source-serif': 'SourceSerif4-Semibold.ttf',
  'source-serif-italic': 'SourceSerif4-SemiboldIt.ttf',
};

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
