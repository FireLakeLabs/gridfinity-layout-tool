// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { artBounds, bookArtIssue } from '@/shared/utils/bookArt';
import { placeBookArt } from '@/shared/utils/bookInlays';
import { resolveBookPlan } from '@/shared/utils/bookPlan';
import { BOOK_SVG_MAX_BYTES, parseBookSvg } from './bookSvg';

const svg = (markup: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${markup}</svg>`;

describe('book SVG import', () => {
  it('applies inherited transforms, normalizes to the ink bounds and preserves holes', () => {
    const result = parseBookSvg(
      svg(
        '<g transform="translate(40,10) rotate(90)" fill-rule="evenodd">' +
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

  it.each([
    ['<path d="M0 0L20 0L20 20"/>', 'open'],
    ['<path d="M0 0L20 0L20 20Z M30 30L40 40"/>', 'open'],
    ['<path d="M0 0L20 20L0 20L20 0Z"/>', 'topology'],
    ['<rect width="20" height="20"/><rect x="10" width="20" height="20"/>', 'topology'],
    ['<text>Convert me</text><rect width="20" height="20"/>', 'text'],
    ['<rect width="20" height="20" transform="scale(0)"/>', 'transform'],
    ['<rect width="20" height="20" transform="scale(malformed)"/>', 'transform'],
    ['<rect width="20" height="20" transform="oops(1)"/>', 'transform'],
    ['<rect width="20" height="20" style="stroke:black;fill:none"/>', 'unsupported'],
    ['<rect width="20" height="20"/><rect x="30" width="20" height="20" fill="red"/>', 'colors'],
    ['<image href="https://example.invalid/no-load.svg"/>', 'unsupported'],
    ['<script>alert(1)</script>', 'unsupported'],
    ['<path d="!!!"/>', 'xml'],
  ])('rejects %s with a reason', (markup, error) => {
    expect(parseBookSvg(svg(markup))).toEqual({ error });
  });

  it('rejects oversized files and XML entities before parsing', () => {
    expect(parseBookSvg(' '.repeat(BOOK_SVG_MAX_BYTES + 1))).toEqual({ error: 'size' });
    expect(parseBookSvg('<!DOCTYPE svg [<!ENTITY test "a">]>' + svg(''))).toEqual({ error: 'xml' });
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
