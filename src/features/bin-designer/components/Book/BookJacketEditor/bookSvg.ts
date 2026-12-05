import polygonClipping from 'polygon-clipping';
import type { MultiPolygon, Polygon } from 'polygon-clipping';
import { paintPolygon } from '@/shared/scanTrace/colorSegment';
import { findToolBlobs } from '@/shared/scanTrace/toolBlobs';
import { SaxesParser } from 'saxes';
import { SVGPathData, SVGPathDataTransformer } from 'svg-pathdata';
import type { BookArtPoint, BookArtRegion } from '@/shared/types/bookJacket';
import { BOOK_ART_REGION_LIMIT, BOOK_ART_VERTEX_LIMIT } from '@/shared/types/bookJacket';
import {
  artArea,
  artBounds,
  insideArtRing,
  validArtRing,
  validBookArtTopology,
} from '@/shared/utils/bookArt';
import { outlinesTouch, proxyIndices } from '@/shared/utils/outlineSegments';
import { flattenPath } from '@/shared/utils/pathGeometryBezier';
import { IDENTITY, multiplyMatrices, svgTransformMatrix } from '@/shared/utils/svg';
import type { Matrix } from '@/shared/utils/svg';
import { convertContour, splitContours } from '../../panel/CutoutsSection/svgImport/svgConvertPath';

export const BOOK_SVG_MAX_BYTES = 128 * 1024;
const SVG_NS = 'http://www.w3.org/2000/svg';
const NUMBER = /^[+-]?(?:\d*\.\d+|\d+\.?)(?:e[+-]?\d+)?$/i;
const TRANSFORM = /([a-zA-Z]{1,9})\(([^()]*)\)/g;
const ARITY: Readonly<Record<string, readonly number[]>> = {
  matrix: [6],
  translate: [1, 2],
  scale: [1, 2],
  rotate: [1, 3],
  skewX: [1],
  skewY: [1],
};
const ATTRIBUTES: Readonly<Record<string, readonly string[]>> = {
  svg: [
    'xmlns',
    'xmlns:xlink',
    'xml:space',
    'viewBox',
    'width',
    'height',
    'version',
    'x',
    'y',
    'preserveAspectRatio',
    'enable-background',
  ],
  metadata: [],
  g: [],
  title: [],
  desc: [],
  path: ['d', 'vector-effect'],
  rect: ['x', 'y', 'width', 'height', 'rx', 'ry'],
  polygon: ['points'],
  circle: ['cx', 'cy', 'r'],
  ellipse: ['cx', 'cy', 'rx', 'ry'],
};
const PAINT = ['fill', 'fill-rule', 'stroke', 'stroke-width', 'stroke-linecap'] as const;

export type BookSvgError =
  | 'size'
  | 'xml'
  | 'text'
  | 'open'
  | 'unsupported'
  | 'transform'
  | 'topology'
  | 'colors'
  | 'empty';
type SvgResult =
  | {
      readonly regions: BookArtRegion[];
      readonly sourceVertices: number;
      readonly vertices: number;
    }
  | { readonly error: BookSvgError };

class SvgProblem extends Error {
  readonly reason: BookSvgError;
  constructor(reason: BookSvgError) {
    super(reason);
    this.reason = reason;
  }
}

const reject = (reason: BookSvgError): never => {
  throw new SvgProblem(reason);
};

function numbers(value: string, error: BookSvgError = 'unsupported'): number[] {
  return value
    .trim()
    .split(/[ ,\t\r\n]+/)
    .map((token) => {
      const number = Number(token);
      return NUMBER.test(token) && Math.abs(number) <= 1e8 ? number : reject(error);
    });
}

function readTransform(value: string): Matrix {
  const parts = [...value.matchAll(TRANSFORM)];
  if (!parts.length || /[^\s,]/.test(value.replace(TRANSFORM, ''))) reject('transform');
  let matrix = IDENTITY;
  for (const [, name, raw] of parts) {
    const args = numbers(raw, 'transform');
    if (!Object.hasOwn(ARITY, name) || !ARITY[name].includes(args.length)) reject('transform');
    matrix = multiplyMatrices(matrix, svgTransformMatrix(name, args));
  }
  return matrix;
}

type Attributes = Readonly<Partial<Record<string, string>>>;

function roundedBoxPath(x: number, y: number, w: number, h: number, rx: number, ry: number) {
  if (w <= 0 || h <= 0 || rx < 0 || ry < 0) return reject('topology');
  if (rx === 0 || ry === 0) return `M${x} ${y}h${w}v${h}h${-w}Z`;
  const arc = (dx: number, dy: number) => `a${rx} ${ry} 0 0 1 ${dx} ${dy}`;
  const horizontal = w - 2 * rx;
  const vertical = h - 2 * ry;
  return `M${x + rx} ${y}h${horizontal}${arc(rx, ry)}v${vertical}${arc(-rx, ry)}h${-horizontal}${arc(-rx, -ry)}v${-vertical}${arc(rx, -ry)}Z`;
}

function shapePath(tag: string, attributes: Attributes): string {
  const n = (attr: string, fallback = 0) => {
    const raw = attributes[attr];
    if (raw === undefined) return fallback;
    const parsed = numbers(raw.replace(/px$/, ''));
    return parsed.length === 1 ? parsed[0] : reject('unsupported');
  };
  switch (tag) {
    case 'path':
      return attributes.d ?? '';
    case 'polygon': {
      const coordinates = numbers(attributes.points ?? '');
      if (coordinates.length < 6 || coordinates.length % 2) return reject('topology');
      return `M${coordinates.join(' ')}Z`;
    }
    case 'rect': {
      const x = n('x'),
        y = n('y'),
        w = n('width'),
        h = n('height');
      const rx = Math.min(w / 2, n('rx', n('ry')));
      const ry = Math.min(h / 2, n('ry', n('rx')));
      return roundedBoxPath(x, y, w, h, rx, ry);
    }
    default: {
      const x = n('cx'),
        y = n('cy'),
        rx = n('rx', n('r')),
        ry = n('ry', n('r'));
      return roundedBoxPath(x - rx, y - ry, rx * 2, ry * 2, rx, ry);
    }
  }
}

function readPaint(attributes: Attributes, paint: ReadonlyMap<string, string> | undefined) {
  const result = new Map(paint);
  for (const property of PAINT) {
    const value = attributes[property];
    if (value !== undefined) result.set(property, value.trim().toLowerCase());
  }
  for (const entry of (attributes.style ?? '').split(';')) {
    if (!entry.trim()) continue;
    const parts = entry.split(':').map((part) => part.trim().toLowerCase());
    const [key, value] = parts;
    if (key === 'enable-background' && /^(?:new|accumulate)(?:[ .+0-9-]+)?$/.test(value)) continue;
    if (parts.length !== 2 || !value || !PAINT.some((property) => property === key))
      reject('unsupported');
    result.set(key, value);
  }
  return result;
}

function nest(rings: BookArtPoint[][], evenOdd: boolean): BookArtRegion[] {
  if (
    rings.some(
      (ring, i) =>
        !validArtRing(ring) || rings.slice(0, i).some((other) => outlinesTouch(ring, other))
    )
  )
    reject('topology');
  const sorted = [...rings].sort((a, b) => Math.abs(artArea(b)) - Math.abs(artArea(a)));
  const boundaries: { ring: BookArtPoint[]; winding: number; region?: BookArtRegion }[] = [];
  const regions: BookArtRegion[] = [];
  const filled = (winding: number) => (evenOdd ? winding % 2 !== 0 : winding !== 0);
  for (const ring of sorted) {
    const parent = boundaries.findLast((candidate) => insideArtRing(ring[0], candidate.ring));
    const before = parent?.winding ?? 0;
    const winding = before + Math.sign(artArea(ring));
    let region = parent?.region;
    if (!filled(before) && filled(winding)) {
      region = { outer: ring, holes: [] };
      regions.push(region);
    } else if (filled(before) && !filled(winding)) {
      region?.holes.push(ring);
      region = undefined;
    }
    boundaries.push({ ring, winding, region });
  }
  return regions;
}

interface SvgFrame {
  group: boolean;
  paint: ReadonlyMap<string, string>;
  matrix: Matrix;
}

export function decodeBookSvg(bytes: Uint8Array): string {
  const declaration = new TextDecoder().decode(bytes.subarray(0, 256));
  const latin = /^\s*<\?xml\b[^?]*encoding=["']iso-8859-1["']/i.test(declaration);
  return new TextDecoder(latin ? 'iso-8859-1' : 'utf-8', { fatal: true }).decode(bytes);
}

function isDark(fill: string): boolean | undefined {
  if (fill === 'black') return true;
  if (fill === 'white') return false;
  if (!fill.startsWith('#')) return undefined;
  const hex = fill.length === 4 ? fill.slice(1).replace(/[0-9a-f]/g, '$&$&') : fill.slice(1);
  const [red, green, blue] = [0, 2, 4].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue < 128;
}

function rasterComposite(shapes: readonly { regions: BookArtRegion[]; fill: string }[]) {
  const pitch = 1100;
  const side = pitch + 16;
  const ink = new Uint8Array(side * side);
  const toPixels = (ring: BookArtPoint[]) =>
    ring.map(({ x, y }) => ({ x: x * pitch + 8, y: y * pitch + 8 }));
  for (const { regions, fill } of shapes) {
    const dark = isDark(fill);
    if (dark === undefined) return reject('colors');
    const layer = new Uint8Array(ink.length);
    for (const { outer, holes } of regions) {
      paintPolygon(layer, toPixels(outer), side, side, 1);
      for (const hole of holes) paintPolygon(layer, toPixels(hole), side, side, 0);
    }
    for (let i = 0; i < ink.length; i++) {
      if (layer[i]) ink[i] = dark ? 1 : 0;
    }
  }
  const toPoints = (ring: readonly BookArtPoint[]) =>
    ring.map(({ x, y }) => ({ x: (x - 8) / pitch, y: (y - 8) / pitch }));
  return findToolBlobs({ width: side, height: side, data: ink }, 4, 0.00008).map(
    ({ contour, holes }) => ({
      outer: toPoints(contour),
      holes: holes.map(toPoints),
    })
  );
}

function composite(shapes: readonly { regions: BookArtRegion[]; fill: string }[]): BookArtRegion[] {
  let ink: MultiPolygon = [];
  for (const { regions, fill } of shapes) {
    const dark = isDark(fill);
    if (dark === undefined) return reject('colors');
    const polygons: Polygon[] = regions.map(({ outer, holes }) =>
      [outer, ...holes].map((ring) =>
        [...ring, ring[0]].map(({ x, y }) => [Math.round(x * 1e6), Math.round(y * 1e6)])
      )
    );
    try {
      if (dark) ink = polygonClipping.union(ink, ...polygons);
      else if (ink.length) ink = polygonClipping.difference(ink, ...polygons);
    } catch {
      return rasterComposite(shapes);
    }
  }
  return ink.map((polygon) => {
    const [outer, ...holes] = polygon.map((ring) =>
      ring.slice(0, -1).map(([x, y]) => ({ x: x / 1e6, y: y / 1e6 }))
    );
    return { outer, holes };
  });
}

function parse(source: string, monochrome: boolean) {
  if (new TextEncoder().encode(source).byteLength > BOOK_SVG_MAX_BYTES) return reject('size');

  const parser = new SaxesParser();
  const stack: SvgFrame[] = [];
  const shapes: {
    contours: NonNullable<ReturnType<typeof convertContour>>[];
    evenOdd: boolean;
    fill: string;
    strokeWidth?: number;
  }[] = [];
  let color: string | undefined;
  let viewport: number[] | undefined;
  let elements = 0;
  let commands = 0;

  parser.on('doctype', (declaration) => {
    // Saxes does not resolve external DTDs. Recognize legacy SVG declarations
    // with fixed identifiers and reject all internal subsets and entity definitions.
    if (
      !/^\s*svg\s+PUBLIC\s+["']-\/\/W3C\/\/DTD SVG (?:1\.[01]|20010904)\/\/EN["']\s+["']http:\/\/www\.w3\.org\/(?:TR\/2001\/REC-SVG-20010904\/DTD\/svg10|Graphics\/SVG\/1\.1\/DTD\/svg11)\.dtd["']\s*$/.test(
        declaration
      )
    )
      reject('xml');
  });
  parser.on('processinginstruction', ({ target }) => {
    if (target.toLowerCase() === 'xml-stylesheet') reject('xml');
  });
  parser.on('opentag', ({ name: tag, attributes }) => {
    const parent = stack.at(-1);
    const root = parent === undefined;
    // The root's default namespace applies to every allowlisted, unprefixed tag.
    if (root && (tag !== 'svg' || attributes.xmlns !== SVG_NS)) return reject('xml');
    if (parent?.group === false || (!root && tag === 'svg')) return reject('unsupported');
    if (elements++ > 512) return reject('size');
    if (tag === 'text' || tag === 'tspan') return reject('text');
    if (tag === 'line' || tag === 'polyline') return reject('open');
    const metadata = tag === 'title' || tag === 'desc' || tag === 'metadata';
    const group = root || tag === 'g';
    if (!Object.hasOwn(ATTRIBUTES, tag)) return reject('unsupported');

    const allowed = [
      'id',
      ...ATTRIBUTES[tag],
      ...(metadata ? [] : ['style', ...PAINT]),
      ...(root || metadata ? [] : ['transform']),
    ];
    if (Object.keys(attributes).some((name) => !allowed.includes(name)))
      return reject('unsupported');
    if (Object.hasOwn(attributes, 'viewBox')) {
      viewport = numbers(attributes.viewBox);
      if (viewport.length !== 4 || viewport[2] <= 0 || viewport[3] <= 0)
        return reject('unsupported');
    }

    const inherited = parent?.matrix ?? IDENTITY;
    const matrix = Object.hasOwn(attributes, 'transform')
      ? multiplyMatrices(inherited, readTransform(attributes.transform))
      : inherited;
    const paint = readPaint(attributes, parent?.paint);
    stack.push({ group, paint, matrix });
    if (group || metadata) return;

    const stroke = paint.get('stroke') ?? 'none';
    const vectorEffect = (attributes as Attributes)['vector-effect'];
    const strokeOnly = monochrome && paint.get('fill') === 'none' && stroke !== 'none';
    const fill = strokeOnly ? stroke : (paint.get('fill') ?? 'black');
    const strokeWidth = strokeOnly ? Number(paint.get('stroke-width') ?? 1) : undefined;
    if (
      (strokeOnly &&
        (!(strokeWidth && strokeWidth > 0 && strokeWidth <= 1e6) ||
          (paint.get('stroke-linecap') ?? 'butt') !== 'butt' ||
          (vectorEffect !== undefined && vectorEffect !== 'non-scaling-stroke'))) ||
      (!strokeOnly && vectorEffect !== undefined)
    )
      return reject('unsupported');
    const rule = paint.get('fill-rule') ?? 'nonzero';
    if (
      fill === 'none' ||
      fill === 'transparent' ||
      !/^(?:#[0-9a-f]{3}(?:[0-9a-f]{3})?|[a-z]+)$/.test(fill) ||
      (!strokeOnly && stroke !== 'none') ||
      (rule !== 'evenodd' && rule !== 'nonzero')
    )
      return reject('unsupported');
    const ink = fill === '#000' || fill === '#000000' ? 'black' : fill;
    if (!monochrome && color && color !== ink) return reject('colors');
    color = ink;
    if (
      matrix.some((v) => !Number.isFinite(v)) ||
      Math.abs(matrix[0] * matrix[3] - matrix[1] * matrix[2]) < 1e-15
    )
      return reject('transform');
    const data = new SVGPathData(shapePath(tag, attributes));
    if (
      data.commands.some((command) =>
        Object.values(command).some(
          (value) => typeof value === 'number' && !(Math.abs(value) <= 1e8)
        )
      )
    )
      return reject('unsupported');
    const parts = splitContours(data.commands);
    if (
      !strokeOnly &&
      parts.some(
        (part) => part.findIndex(({ type }) => type === SVGPathData.CLOSE_PATH) !== part.length - 1
      )
    )
      return reject('open');
    commands += data.commands.length;
    if (commands > 12_000 || parts.length > 256) return reject('size');
    const converted = splitContours(
      data.toAbs().normalizeST().transform(SVGPathDataTransformer.NORMALIZE_HVZ()).commands
    );
    const contours = converted.flatMap((part) => {
      const contour = convertContour(part, matrix, { minX: 0, minY: 0, width: 0, height: 0 });
      if (contour) return [contour];
      if (monochrome) return [];
      return reject('topology');
    });
    const uniformScale = Math.hypot(matrix[0], matrix[1]);
    if (
      strokeOnly &&
      vectorEffect !== 'non-scaling-stroke' &&
      (Math.abs(uniformScale - Math.hypot(matrix[2], matrix[3])) > 1e-6 ||
        Math.abs(matrix[0] * matrix[2] + matrix[1] * matrix[3]) > 1e-6)
    )
      return reject('unsupported');
    shapes.push({
      contours,
      evenOdd: rule === 'evenodd',
      fill: ink,
      strokeWidth:
        strokeWidth === undefined
          ? undefined
          : strokeWidth * (vectorEffect === 'non-scaling-stroke' ? 1 : uniformScale),
    });
  });
  parser.on('closetag', () => stack.pop());
  parser.write(source).close();

  const specs = shapes.flatMap(({ contours }) => contours);
  if (!specs.length) return reject('empty');
  const span = artBounds(
    specs.flatMap(({ x, y, width, depth }) => [
      { x, y },
      { x: x + width, y: y + depth },
    ])
  );
  const tolerance = Math.max(span.xMax - span.xMin, span.yMax - span.yMin) * 0.00016;
  let sourceVertices = 0;
  const flattened = shapes.map(({ contours, evenOdd, fill, strokeWidth }) => ({
    strokeWidth,
    evenOdd,
    fill,
    rings: contours.map(({ path }) => {
      const ring = flattenPath(path ?? [], tolerance, strokeWidth === undefined).map(
        ({ x, y }) => ({ x, y: -y })
      );
      sourceVertices += ring.length;
      if (sourceVertices > 32_000) reject('size');
      return ring;
    }),
  }));
  const { xMin, xMax, yMin, yMax } = artBounds(flattened.flatMap(({ rings }) => rings).flat());
  const size = Math.max(xMax - xMin, yMax - yMin);
  if (!Number.isFinite(size) || size <= 0) return reject('topology');
  if (
    viewport &&
    (xMin < viewport[0] - tolerance ||
      xMax > viewport[0] + viewport[2] + tolerance ||
      yMin < viewport[1] - tolerance ||
      yMax > viewport[1] + viewport[3] + tolerance)
  )
    return reject('unsupported');
  const layers = flattened.map(({ rings, evenOdd, fill, strokeWidth }) => {
    const normalized = rings.map((ring) =>
      ring.map(({ x, y }) => ({ x: (x - xMin) / size, y: (y - yMin) / size }))
    );
    if (strokeWidth !== undefined) {
      const half = strokeWidth / size / 2;
      return {
        fill,
        regions: normalized.flatMap((ring) =>
          ring.slice(1).flatMap((b, i) => {
            const a = ring[i];
            const length = Math.hypot(b.x - a.x, b.y - a.y);
            if (length < 1e-8) return [];
            const x = ((a.y - b.y) * half) / length;
            const y = ((b.x - a.x) * half) / length;
            return [
              {
                outer: [
                  { x: a.x + x, y: a.y + y },
                  { x: b.x + x, y: b.y + y },
                  { x: b.x - x, y: b.y - y },
                  { x: a.x - x, y: a.y - y },
                ],
                holes: [],
              },
            ];
          })
        ),
      };
    }
    return {
      fill,
      regions: nest(
        normalized.map((points) => {
          if (!monochrome || validArtRing(points)) return points;
          const indices = proxyIndices(points, 0.00004, Infinity);
          return indices.length >= 3 ? indices.map((i) => points[i]) : points;
        }),
        evenOdd
      ),
    };
  });
  const artwork = monochrome ? composite(layers) : layers.flatMap(({ regions }) => regions);
  if (!artwork.length) return reject('empty');
  if (artwork.length > BOOK_ART_REGION_LIMIT) return reject('size');

  for (const error of [0, 0.0002, 0.00035, 0.0006, 0.0009, 0.0013, 0.0018, 0.0024, 0.003]) {
    let vertices = 0;
    const simplify = (ring: BookArtPoint[]) => {
      const indices = error > 0 && ring.length > 3 ? proxyIndices(ring, error, Infinity) : [];
      const result = indices.length >= 3 ? indices.map((index) => ring[index]) : ring;
      vertices += result.length;
      return result;
    };
    const regions = artwork.map(({ outer, holes }) => ({
      outer: simplify(outer),
      holes: holes.map(simplify),
    }));
    if (vertices <= BOOK_ART_VERTEX_LIMIT && validBookArtTopology(regions)) {
      const bounds = artBounds(regions.flatMap(({ outer }) => outer));
      const scale = Math.max(bounds.xMax - bounds.xMin, bounds.yMax - bounds.yMin);
      const normalize = (ring: BookArtPoint[]) =>
        ring.map(({ x, y }) => ({ x: (x - bounds.xMin) / scale, y: (y - bounds.yMin) / scale }));
      return {
        regions: regions.map(({ outer, holes }) => ({
          outer: normalize(outer),
          holes: holes.map(normalize),
        })),
        sourceVertices,
        vertices,
      };
    }
    if (!monochrome && vertices <= BOOK_ART_VERTEX_LIMIT && error === 0) return reject('topology');
  }
  return reject('size');
}

export function parseBookSvg(source: string, monochrome = false): SvgResult {
  try {
    return parse(source, monochrome);
  } catch (error) {
    return { error: error instanceof SvgProblem ? error.reason : 'xml' };
  }
}
