import type { BookItemStructure, BookStructure, BookTextSetting } from '@/shared/types/book';

type LetteringStyle = Omit<BookTextSetting, 'text'>;
type Fields<P extends string, T> = { [K in keyof T as `${P}.${K & (string | number)}`]: T[K] };

function fields<P extends string, T extends object>(prefix: P, group: T): Fields<P, T> {
  return Object.fromEntries(
    Object.entries(group).map(([key, value]) => [`${prefix}.${key}`, value])
  ) as Fields<P, T>;
}

function mergeFields<P extends string, T extends object>(
  prefix: P,
  original: T,
  overrides: Partial<Fields<P, T>>
): T {
  return Object.fromEntries(
    Object.entries(original).map(([key, value]) => [
      key,
      Reflect.get(overrides, `${prefix}.${key}`) ?? value,
    ])
  ) as T;
}

function letteringStyle({ text: _text, ...style }: BookTextSetting): LetteringStyle {
  return style;
}

function bookSeriesStyle(book: BookStructure) {
  return {
    ...book.jacket,
    ...fields('fit', book.fit),
    ...fields('color', book.colors),
    ...fields('tool', book.toolheads),
    titleStyle: letteringStyle(book.text.title),
    author: book.text.author,
    spineStyle: letteringStyle(book.text.spineText),
    magnetId: book.magnetId,
    closureMagnets: book.closureMagnets,
    snapLatch: book.snapLatch,
  };
}

type BookSeriesStyle = ReturnType<typeof bookSeriesStyle>;
export type BookSeriesField = keyof BookSeriesStyle;
export type BookOverrides = Partial<BookSeriesStyle>;

export function applyBookSeries(
  volume: BookItemStructure,
  series: BookItemStructure,
  overrides: BookOverrides
): BookItemStructure {
  return {
    ...volume,
    magnetId: overrides.magnetId ?? series.magnetId,
    closureMagnets: overrides.closureMagnets ?? series.closureMagnets,
    snapLatch: overrides.snapLatch ?? series.snapLatch,
    fit: mergeFields('fit', series.fit, overrides),
    colors: mergeFields('color', series.colors, overrides),
    toolheads: mergeFields('tool', series.toolheads, overrides),
    jacket: {
      bands: overrides.bands !== undefined ? overrides.bands : series.jacket.bands,
      pageTexture: overrides.pageTexture ?? series.jacket.pageTexture,
      decorations: overrides.decorations ?? series.jacket.decorations,
    },
    text: {
      title: {
        ...(overrides.titleStyle ?? letteringStyle(series.text.title)),
        text: volume.text.title.text,
      },
      author: overrides.author ?? series.text.author,
      spineText: {
        ...(overrides.spineStyle ?? letteringStyle(series.text.spineText)),
        text: volume.text.spineText.text,
      },
    },
  };
}

export function sameBookSeriesStyle(a: BookStructure, b: BookStructure): boolean {
  return JSON.stringify(bookSeriesStyle(a)) === JSON.stringify(bookSeriesStyle(b));
}

export function updateBookOverrides(
  overrides: BookOverrides,
  series: BookItemStructure,
  before: BookItemStructure,
  after: BookItemStructure
): BookOverrides {
  const base = bookSeriesStyle(series);
  const existing = bookSeriesStyle(before);
  const edit = bookSeriesStyle(after);
  const next = { ...overrides };
  for (const field of Object.keys(edit) as BookSeriesField[]) {
    if (JSON.stringify(edit[field]) === JSON.stringify(existing[field])) continue;
    if (JSON.stringify(edit[field]) === JSON.stringify(base[field]))
      Reflect.deleteProperty(next, field);
    else Object.assign(next, { [field]: edit[field] });
  }
  return next;
}
