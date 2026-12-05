// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { artBounds, bookArtIssue } from '@/shared/utils/bookArt';
import { placeBookArt } from '@/shared/utils/bookInlays';
import { resolveBookPlan } from '@/shared/utils/bookPlan';
import { BOOK_SVG_MAX_BYTES, parseBookSvg } from './bookSvg';

const svg = (markup: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${markup}</svg>`;

describe('book SVG import', () => {
  it('extracts geometry without passing the file to a browser markup parser', () => {
    const parser = vi.spyOn(DOMParser.prototype, 'parseFromString');
    try {
      expect(parseBookSvg(svg('<rect width="20" height="20"/>'))).toHaveProperty('regions');
      expect(parser).not.toHaveBeenCalled();
    } finally {
      parser.mockRestore();
    }
  });

  it('applies inherited transforms, normalizes to the ink bounds and preserves holes', () => {
    const result = parseBookSvg(
      svg(
        '<g transform="translate( 40,10 ) rotate(90)" fill-rule="evenodd">' +
          '<path d="M0 0H40V20H0Z M10 5H30V15H10Z"/></g>'
      )
    );
    if ('error' in result) throw new Error(result.error);
    expect(result.regions).toHaveLength(1);
    expect(result.regions[0].holes).toHaveLength(1);
    expect(artBounds(result.regions[0].outer)).toMatchObject({
      xMin: 0,
      xMax: 0.5,
      yMin: 0,
      yMax: 1,
    });
  });

  it('keeps curved contours with mixed SVG commands and rounded, transformed primitives', () => {
    const result = parseBookSvg(
      svg(
        '<path d="M5 20q0 -15 12 -15t12 15c0 6 -6 9 -12 9s-12 -3 -12 -9z"/>' +
          '<rect x="45" y="40" width="24" height="16" rx="5" ry="3" transform="rotate(9 50 50)"/>' +
          '<circle cx="80" cy="80" r="8"/>'
      )
    );
    if ('error' in result) throw new Error(result.error);
    expect(result.regions).toHaveLength(3);
    expect(result.regions.every(({ outer }) => outer.length > 16)).toBe(true);
  });

  it('assigns a hole through an intermediate filled contour under the nonzero rule', () => {
    const result = parseBookSvg(
      svg('<path d="M0 0H80V80H0Z M10 10H70V70H10Z M20 20V60H60V20Z M30 30V50H50V30Z"/>')
    );
    if ('error' in result) throw new Error(result.error);
    expect(result.regions).toHaveLength(1);
    expect(result.regions[0].holes).toHaveLength(1);
    expect(artBounds(result.regions[0].holes[0])).toEqual({
      xMin: 0.375,
      xMax: 0.625,
      yMin: 0.375,
      yMax: 0.625,
    });
  });

  it.each([
    ['<path d="M0 0L20 0L20 20"/>', 'open'],
    ['<path d="M0 0L20 0L20 20Z M30 30L40 40"/>', 'open'],
    ['<path d="M0 0L20 0L20 20Z L30 30Z"/>', 'open'],
    ['<path d="M0 0L20 20L0 20L20 0Z"/>', 'topology'],
    ['<rect width="20" height="20"/><rect x="10" width="20" height="20"/>', 'topology'],
    ['<text>Convert me</text><rect width="20" height="20"/>', 'text'],
    ['<rect width="20" height="20" transform="scale(0)"/>', 'transform'],
    ['<rect width="20" height="20" transform="scale(malformed)"/>', 'transform'],
    ['<rect width="20" height="20" transform="oops(1)"/>', 'transform'],
    ['<rect width="20" height="20" style="stroke:black;fill:none"/>', 'unsupported'],
    ['<rect width="20" height="20"/><rect x="30" width="20" height="20" fill="red"/>', 'colors'],
    ['<image href="https://example.invalid/no-load.svg"/>', 'unsupported'],
    ['<g xmlns="urn:other"><rect width="20" height="20"/></g>', 'unsupported'],
    ['<other:rect width="20" height="20"/>', 'unsupported'],
    ['<script>alert(1)</script>', 'unsupported'],
    ['<path d="!!!"/>', 'xml'],
  ])('rejects %s with a reason', (markup, error) => {
    expect(parseBookSvg(svg(markup))).toEqual({ error });
  });

  it('rejects oversized files, entity declarations and stylesheet references', () => {
    expect(parseBookSvg(' '.repeat(BOOK_SVG_MAX_BYTES + 1))).toEqual({ error: 'size' });
    expect(parseBookSvg('<!DOCTYPE svg [<!ENTITY test "a">]>' + svg(''))).toEqual({ error: 'xml' });
    expect(
      parseBookSvg('<?xml-stylesheet href="https://example.invalid/art.css"?>' + svg(''))
    ).toEqual({ error: 'xml' });
  });

  it('tests real line thickness at the selected millimeter size', () => {
    const result = parseBookSvg(svg('<path d="M0 0H90V4H10V80H0Z"/>'));
    if ('error' in result) throw new Error(result.error);
    const plan = resolveBookPlan();
    const place = (sizeMm: number) =>
      placeBookArt(
        {
          kind: 'art',
          face: 'frontCover',
          regions: result.regions,
          toolhead: 3,
          x: 50,
          y: 50,
          turn: 0,
          sizeMm,
        },
        plan.jacket.faces.frontCover
      );
    expect(bookArtIssue(place(10).regions)).toBe('stroke');
    expect(bookArtIssue(place(30).regions)).toBeUndefined();
  });
});

it('combines overlapping dark fills and removes later light fills in silhouette mode', () => {
  const result = parseBookSvg(
    svg(
      '<rect width="70" height="60"/><rect x="30" width="60" height="60"/>' +
        '<ellipse cx="45" cy="30" rx="12" ry="10" fill="#fff"/>'
    ),
    true
  );
  if ('error' in result) throw new Error(result.error);
  expect(result.regions).toHaveLength(1);
  expect(result.regions[0].holes).toHaveLength(1);
  expect(result.vertices).toBeLessThan(result.sourceVertices);
});

it('simplifies a compound curved graphic to the bounded polygon budget', () => {
  const circles = Array.from(
    { length: 25 },
    (_, i) => `<circle cx="${10 + (i % 5) * 20}" cy="${10 + Math.floor(i / 5) * 20}" r="9"/>`
  );
  const result = parseBookSvg(svg(circles.join('')));
  if ('error' in result) throw new Error(result.error);
  expect(result.regions).toHaveLength(25);
  expect(result.sourceVertices).toBeGreaterThan(1000);
  expect(result.vertices).toBeLessThanOrEqual(1000);
});
