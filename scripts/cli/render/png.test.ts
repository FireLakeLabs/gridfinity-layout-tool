import { crc32, inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { encodePng } from './png';

describe('encodePng', () => {
  it('round-trips RGB pixels and writes valid chunk checksums', () => {
    const pixels = Uint8Array.of(255, 0, 0, 1, 2, 3, 0, 255, 0, 0, 0, 255);
    const png = encodePng({ width: 2, height: 2, pixels });
    expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    const chunks = new Map<string, Buffer>();
    for (let at = 8; at < png.length;) {
      const size = png.readUInt32BE(at);
      const type = png.toString('ascii', at + 4, at + 8);
      const end = at + 8 + size;
      expect(png.readUInt32BE(end)).toBe(crc32(png.subarray(at + 4, end)));
      chunks.set(type, png.subarray(at + 8, end));
      at = end + 4;
    }
    expect([...chunks.keys()]).toEqual(['IHDR', 'IDAT', 'IEND']);
    expect([...(chunks.get('IHDR') ?? [])]).toEqual([0, 0, 0, 2, 0, 0, 0, 2, 8, 2, 0, 0, 0]);
    expect([...inflateSync(chunks.get('IDAT') ?? Buffer.alloc(0))]).toEqual([
      0, 255, 0, 0, 1, 2, 3, 0, 0, 255, 0, 0, 0, 255,
    ]);
  });
});
