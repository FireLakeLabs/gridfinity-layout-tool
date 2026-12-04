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
import { outlinesTouch } from '@/shared/utils/outlineSegments';
import { flattenPath } from '@/shared/utils/pathGeometryBezier';
import { IDENTITY, multiplyMatrices, parseTransformAttr } from '@/shared/utils/svg';
import type { Matrix } from '@/shared/utils/svg';
import { convertContour, splitContours } from '../../panel/CutoutsSection/svgImport/svgConvertPath';

export const BOOK_SVG_MAX_BYTES = 128 * 1024;
const SVG_NS = 'http://www.w3.org/2000/svg';
const NUMBER = /^[+-]?(?:\d*\.\d+|\d+\.?)(?:e[+-]?\d+)?$/i;
const TRANSFORM = /([a-zA-Z]+)\(([^()]*)\)/g;
const ARITY: Readonly<Record<string, readonly number[]>> = {
  matrix: [6],
  translate: [1, 2],
  scale: [1, 2],
  rotate: [1, 3],
  skewX: [1],
  skewY: [1],
};
const ATTRIBUTES: Readonly<Record<string, readonly string[]>> = {
  svg: ['xmlns', 'viewBox', 'width', 'height', 'version'],
  g: [],
  title: [],
  desc: [],
  path: ['d'],
  rect: ['x', 'y', 'width', 'height', 'rx', 'ry'],
  polygon: ['points'],
  circle: ['cx', 'cy', 'r'],
  ellipse: ['cx', 'cy', 'rx', 'ry'],
};
const PAINT = ['fill', 'fill-rule', 'stroke'] as const;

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
type SvgResult = { readonly regions: BookArtRegion[] } | { readonly error: BookSvgError };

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
  if (!parts.length || value.replace(TRANSFORM, '').replace(/[\s,]/g, '')) reject('transform');
  for (const [, name, args] of parts) {
    if (!Object.hasOwn(ARITY, name) || !ARITY[name].includes(numbers(args, 'transform').length))
      reject('transform');
  }
  return parseTransformAttr(value);
}

type ReadAttribute = (name: string) => string | undefined;

function shapePath(tag: string, attribute: ReadAttribute): string {
  const n = (attr: string, fallback = 0) => {
    const raw = attribute(attr);
    if (raw === undefined) return fallback;
    const parsed = numbers(raw.replace(/px$/, ''));
    return parsed.length === 1 ? parsed[0] : reject('unsupported');
  };
  switch (tag) {
    case 'path':
      return attribute('d') ?? '';
    case 'polygon': {
      const coordinates = numbers(attribute('points') ?? '');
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
      if (w <= 0 || h <= 0 || rx < 0 || ry < 0) return reject('topology');
      if (rx === 0 || ry === 0) return `M${x} ${y}h${w}v${h}h${-w}Z`;
      const arc = (dx: number, dy: number) => `a${rx} ${ry} 0 0 1 ${dx} ${dy}`;
      const horizontal = w - 2 * rx;
      const vertical = h - 2 * ry;
      return `M${x + rx} ${y}h${horizontal}${arc(rx, ry)}v${vertical}${arc(-rx, ry)}h${-horizontal}${arc(-rx, -ry)}v${-vertical}${arc(rx, -ry)}Z`;
    }
    default: {
      const x = n('cx'),
        y = n('cy'),
        rx = n('rx', n('r')),
        ry = n('ry', n('r'));
      if (rx <= 0 || ry <= 0) return reject('topology');
      return `M${x + rx} ${y}A${rx} ${ry} 0 1 1 ${x - rx} ${y}A${rx} ${ry} 0 1 1 ${x + rx} ${y}Z`;
    }
  }
}

function readPaint(attribute: ReadAttribute, paint: ReadonlyMap<string, string> | undefined) {
  const result = new Map(paint);
  for (const property of PAINT) {
    const value = attribute(property);
    if (value !== undefined) result.set(property, value.trim().toLowerCase());
  }
  for (const entry of (attribute('style') ?? '').split(';')) {
    if (!entry.trim()) continue;
    const parts = entry.split(':').map((part) => part.trim().toLowerCase());
    const [key, value] = parts;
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
    const ancestors = boundaries.filter((parent) => insideArtRing(ring[0], parent.ring));
    const parent = ancestors.at(-1);
    const before = parent?.winding ?? 0;
    const winding = before + Math.sign(artArea(ring));
    const region = filled(winding) && !filled(before) ? { outer: ring, holes: [] } : undefined;
    if (region) regions.push(region);
    if (!filled(winding) && filled(before)) {
      const host = ancestors.findLast((ancestor) => ancestor.region);
      host?.region?.holes.push(ring);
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

function parse(source: string): BookArtRegion[] {
  if (new TextEncoder().encode(source).byteLength > BOOK_SVG_MAX_BYTES) return reject('size');

  const parser = new SaxesParser();
  const stack: SvgFrame[] = [];
  const shapes: { contours: NonNullable<ReturnType<typeof convertContour>>[]; evenOdd: boolean }[] =
    [];
  let color: string | undefined;
  let viewport: number[] | undefined;
  let elements = 0;
  let commands = 0;

  parser.on('doctype', () => reject('xml'));
  parser.on('processinginstruction', ({ target }) => {
    if (target.toLowerCase() === 'xml-stylesheet') reject('xml');
  });
  parser.on('opentag', ({ name: tag, attributes }) => {
    const parent = stack.at(-1);
    const root = parent === undefined;
    // The root's default namespace applies to every allowlisted, unprefixed tag.
    if (root && (tag !== 'svg' || attributes.xmlns !== SVG_NS)) return reject('xml');
    if (parent?.group === false || (!root && tag === 'svg')) return reject('unsupported');
    if (elements++ > 4 * BOOK_ART_REGION_LIMIT) return reject('size');
    if (tag === 'text' || tag === 'tspan') return reject('text');
    if (tag === 'line' || tag === 'polyline') return reject('open');
    const metadata = tag === 'title' || tag === 'desc';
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
    const attribute: ReadAttribute = (name) => attributes[name];
    const viewBox = attribute('viewBox');
    if (viewBox !== undefined) {
      viewport = numbers(viewBox);
      if (viewport.length !== 4 || viewport[2] <= 0 || viewport[3] <= 0)
        return reject('unsupported');
    }

    const transform = attribute('transform');
    const inherited = parent?.matrix ?? IDENTITY;
    const matrix =
      transform === undefined ? inherited : multiplyMatrices(inherited, readTransform(transform));
    const paint = readPaint(attribute, parent?.paint);
    stack.push({ group, paint, matrix });
    if (group || metadata) return;

    const fill = paint.get('fill') ?? 'black';
    const rule = paint.get('fill-rule') ?? 'nonzero';
    if (
      fill === 'none' ||
      fill === 'transparent' ||
      !/^(?:#[0-9a-f]{3}(?:[0-9a-f]{3})?|[a-z]+)$/.test(fill) ||
      (paint.get('stroke') ?? 'none') !== 'none' ||
      (rule !== 'evenodd' && rule !== 'nonzero')
    )
      return reject('unsupported');
    const ink = fill === '#000' || fill === '#000000' ? 'black' : fill;
    if (color && color !== ink) return reject('colors');
    color = ink;
    if (
      matrix.some((v) => !Number.isFinite(v)) ||
      Math.abs(matrix[0] * matrix[3] - matrix[1] * matrix[2]) < 1e-15
    )
      return reject('transform');
    const data = new SVGPathData(shapePath(tag, attribute));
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
      parts.some(
        (part) => part.findIndex(({ type }) => type === SVGPathData.CLOSE_PATH) !== part.length - 1
      )
    )
      return reject('open');
    commands += data.commands.length;
    if (commands > BOOK_ART_VERTEX_LIMIT || parts.length > BOOK_ART_REGION_LIMIT)
      return reject('size');
    const converted = splitContours(
      data.toAbs().normalizeST().transform(SVGPathDataTransformer.NORMALIZE_HVZ()).commands
    );
    const contours = converted.map(
      (part) =>
        convertContour(part, matrix, { minX: 0, minY: 0, width: 0, height: 0 }) ??
        reject('topology')
    );
    shapes.push({ contours, evenOdd: rule === 'evenodd' });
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
  let vertices = 0;
  const flattened = shapes.map(({ contours, evenOdd }) => ({
    evenOdd,
    rings: contours.map(({ path }) => {
      const ring = flattenPath(path ?? [], tolerance).map(({ x, y }) => ({ x, y: -y }));
      vertices += ring.length;
      if (vertices > BOOK_ART_VERTEX_LIMIT) reject('size');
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
  const regions = flattened.flatMap(({ rings, evenOdd }) =>
    nest(
      rings.map((ring) => ring.map(({ x, y }) => ({ x: (x - xMin) / size, y: (y - yMin) / size }))),
      evenOdd
    )
  );
  if (regions.length > BOOK_ART_REGION_LIMIT) return reject('size');
  return validBookArtTopology(regions) ? regions : reject('topology');
}

export function parseBookSvg(source: string): SvgResult {
  try {
    return { regions: parse(source) };
  } catch (error) {
    return { error: error instanceof SvgProblem ? error.reason : 'xml' };
  }
}
