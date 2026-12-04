import type { BookStructure } from '@/shared/types/book';
import type { BookDecoration, BookFace, BookMark } from '@/shared/types/bookJacket';

export type BookTemplate = 'classic' | 'modern';

export function bookTemplate(book: BookStructure, template: BookTemplate): Partial<BookStructure> {
  const classic = template === 'classic';
  const mark = (face: BookFace, kind: BookMark, scale: number, y = 50): BookDecoration => ({
    face,
    kind,
    scale,
    toolhead: 4,
    x: 50,
    y,
    turn: 0,
  });
  const font = classic ? 'source-serif' : 'poppins';
  return {
    text: {
      title: {
        text: book.text.title.text,
        capHeightMm: classic ? 10 : 8,
        font,
        placement: { face: 'frontCover', x: 50, y: 28, turn: 0 },
      },
      author: {
        text: book.text.author.text,
        capHeightMm: classic ? 10 : 8,
        font,
        placement: { face: 'frontCover', x: 50, y: 76, turn: 0 },
      },
      spineText: {
        text: book.text.spineText.text,
        capHeightMm: classic ? 10 : 7,
        font,
        placement: { face: 'spine', x: 50, y: 50, turn: 90 },
      },
    },
    jacket: {
      bands: classic ? 4 : null,
      pageTexture: classic,
      decorations: classic
        ? [mark('backCover', 'frame', 100), mark('frontCover', 'frame', 100)]
        : [
            mark('backCover', 'guards', 100),
            mark('frontCover', 'guards', 100),
            mark('frontCover', 'rule', 55),
          ],
    },
  };
}
