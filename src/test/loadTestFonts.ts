import { loadNodeFonts } from '@/shared/fonts/loadNodeFonts';
export { TEXT_FONT_FILES } from '@/shared/fonts/loadNodeFonts';

export const DEFAULT_TEST_FONTS = ['atkinson', 'atkinson-bold', 'allerta-stencil'] as const;

export function loadTestFonts(families: readonly string[] = DEFAULT_TEST_FONTS): Promise<void> {
  return loadNodeFonts(families);
}
