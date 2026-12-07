import { describe, expect, it } from 'vitest';
import { clickScoreBytes, decodeDataUrl } from './clickScoreFile';

describe('the click score’s bytes', () => {
  it('are the committed Guitar Pro file, decoded once', () => {
    const bytes = clickScoreBytes();
    // A zip, as every .gp (GP7) file is.
    expect(Array.from(bytes.slice(0, 2))).toEqual([0x50, 0x4b]);
    expect(bytes.length).toBeGreaterThan(1000);
    expect(clickScoreBytes()).toBe(bytes);
  });

  it('decodes a base64 data URL to its bytes', () => {
    expect(Array.from(decodeDataUrl('data:application/octet-stream;base64,AAEC/w=='))).toEqual([
      0, 1, 2, 255,
    ]);
  });
});
