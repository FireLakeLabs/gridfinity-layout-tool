import { encodePng, validateSize } from './png';
import type { RgbImage } from './png';
import { renderRgb } from './raster';
import type { RenderMesh, RenderOptions } from './raster';

// Seven top-to-bottom bits per column, stored as five hex bytes.
const GLYPHS: Readonly<Record<string, string>> = {
  A: '7e0909097e',
  B: '7f49494936',
  C: '3e41414122',
  D: '7f4141221c',
  E: '7f49494941',
  F: '7f09090901',
  G: '3e4149497a',
  H: '7f0808087f',
  I: '00417f4100',
  J: '2040413f01',
  K: '7f08142241',
  L: '7f40404040',
  M: '7f020c027f',
  N: '7f0408107f',
  O: '3e4141413e',
  P: '7f09090906',
  Q: '3e4151215e',
  R: '7f09192946',
  S: '2649494932',
  T: '01017f0101',
  U: '3f4040403f',
  V: '1f2040201f',
  W: '3f4038403f',
  X: '6314081463',
  Y: '0304780403',
  Z: '6151494543',
  '0': '3e4549513e',
  '1': '00427f4000',
  '2': '4261514946',
  '3': '2141454b31',
  '4': '1814127f10',
  '5': '2745454539',
  '6': '3c4a494930',
  '7': '0101710907',
  '8': '3649494936',
  '9': '064949291e',
  ' ': '0000000000',
  '-': '0808080808',
  '.': '0060600000',
  ':': '0036360000',
  '/': '2010080402',
  '°': '0205020000',
  '?': '0201510906',
};

export interface ContactSheetTile {
  readonly mesh: RenderMesh;
  readonly caption: string;
  readonly view?: RenderOptions['view'];
}

export interface ContactSheetOptions extends Omit<RenderOptions, 'view'> {
  /** Width and height describe each view. The sheet adds gutters and captions. */
  readonly columns?: number;
}

const GUTTER = 8;
const CAPTION_HEIGHT = 26;
const FONT_SCALE = 2;

function drawCaption(image: RgbImage, caption: string, x: number, y: number, width: number): void {
  const scale = caption.length * 6 * FONT_SCALE <= width ? FONT_SCALE : 1;
  const pitch = 6 * scale;
  const label = Array.from(caption.toUpperCase());
  const left = x + Math.floor((width - label.length * pitch) / 2);
  label.forEach((char, index) => {
    const glyph = GLYPHS[char] ?? GLYPHS['?'];
    for (let column = 0; column < 5; column++) {
      const bits = Number.parseInt(glyph.slice(2 * column, 2 * column + 2), 16);
      for (let row = 0; row < 7; row++) {
        if (!(bits & (1 << row))) continue;
        for (let dy = 0; dy < scale; dy++) {
          for (let dx = 0; dx < scale; dx++) {
            const px = left + index * pitch + column * scale + dx;
            const py = y + row * scale + dy;
            image.pixels.fill(43, (py * image.width + px) * 3, (py * image.width + px) * 3 + 3);
          }
        }
      }
    }
  });
}

export function renderContactSheet(
  tiles: readonly ContactSheetTile[],
  options: ContactSheetOptions = {}
): Buffer {
  if (tiles.length === 0) throw new Error('A contact sheet needs at least one view');
  const {
    width = 520,
    height = 390,
    columns = Math.min(3, tiles.length),
    ...renderOptions
  } = options;
  validateSize(width, height);
  if (!Number.isInteger(columns) || columns < 1 || columns > tiles.length) {
    throw new RangeError('Contact sheet columns must be between one and the number of views');
  }
  const rows = Math.ceil(tiles.length / columns);
  const cellWidth = Math.max(
    width,
    ...tiles.map(({ caption }) => caption.toUpperCase().length * 6)
  );
  const sheetWidth = columns * (cellWidth + GUTTER) + GUTTER;
  const sheetHeight = rows * (height + CAPTION_HEIGHT + GUTTER) + GUTTER;
  const sheet: RgbImage = {
    width: sheetWidth,
    height: sheetHeight,
    pixels: new Uint8Array(sheetWidth * sheetHeight * 3).fill(229),
  };
  tiles.forEach(({ mesh, view, caption }, index) => {
    const tile = renderRgb(mesh, { ...renderOptions, width, height, view });
    const cellX = GUTTER + (index % columns) * (cellWidth + GUTTER);
    const x = cellX + Math.floor((cellWidth - width) / 2);
    const y = GUTTER + Math.floor(index / columns) * (height + CAPTION_HEIGHT + GUTTER);
    for (let row = 0; row < height; row++) {
      sheet.pixels.set(
        tile.pixels.subarray(row * width * 3, (row + 1) * width * 3),
        ((y + row) * sheetWidth + x) * 3
      );
    }
    drawCaption(sheet, caption, cellX, y + height + 6, cellWidth);
  });
  return encodePng(sheet);
}
