import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { VISION_SAMPLE_CATALOG } from '@shared/vision-samples';

// O7: the 1-click OCR samples rendered by scripts/generate-sample-images.ps1 (vitest runs from the repo root).
const SAMPLES_DIR = path.resolve(process.cwd(), 'public', 'samples');
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MIN_WIDTH_PX = 1200;

describe('O7 — synthetic OCR sample images (public/samples)', () => {
  it.each(VISION_SAMPLE_CATALOG.map((sample) => sample.id))('%s.png exists, is a PNG and is at least 1200px wide', (id) => {
    const file = path.join(SAMPLES_DIR, `${id}.png`);
    expect(existsSync(file)).toBe(true);

    const bytes = readFileSync(file);
    expect(bytes.subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);
    // The first chunk is IHDR; its width is the big-endian uint32 at bytes 16-19.
    expect(bytes.toString('ascii', 12, 16)).toBe('IHDR');
    expect(bytes.readUInt32BE(16)).toBeGreaterThanOrEqual(MIN_WIDTH_PX);
  });

  it('the obsolete KYB samples (kyb-*.png) are gone', () => {
    const leftovers = readdirSync(SAMPLES_DIR).filter((name) => /^kyb-.*\.png$/i.test(name));
    expect(leftovers).toEqual([]);
  });
});
