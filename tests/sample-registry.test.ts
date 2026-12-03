import { describe, expect, it } from 'vitest';
import type { VisionSampleId } from '@shared/types';
import { samplesForTarget, VISION_SAMPLE_CATALOG } from '@shared/vision-samples';
import { FallbackAiProvider } from '@server/ai/providers/fallback.provider';
import { getVisionSample, sampleFilePath, VISION_SAMPLES } from '@server/ai/sample-registry';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const fallback = new FallbackAiProvider();

describe('O1 — OCR sample registry (allowlist + ground truth)', () => {
  it('lists the 5 samples once each, with a ground truth of the same target', () => {
    const ids = VISION_SAMPLE_CATALOG.map((s) => s.id);
    expect(new Set(ids).size).toBe(5);
    for (const id of ids) {
      const entry = VISION_SAMPLES[id];
      expect(entry.groundTruth.target).toBe(entry.target);
      expect(entry.publicPath).toBe(`/samples/${id}.png`);
      expect(sampleFilePath(entry, '/srv/public').replace(/\\/g, '/')).toBe(`/srv/public/samples/${id}.png`);
    }
    expect(samplesForTarget('PB2_BILL').map((s) => s.id)).toEqual(['fake-bill-edited', 'napas-timeout-bill']);
    expect(samplesForTarget('PB4_NOTARIZED')).toHaveLength(2);
  });

  it.each(['../fake-bill-edited', 'fake-bill-edited.png', 'constructor', '__proto__', '', 'kyb-storefront'])(
    'rejects %j (own keys of the allowlist only)',
    (bad) => {
      expect(getVisionSample(bad)).toBeNull();
    },
  );

  it('the short-notice sample is the sample with fewer than 15 days of notice; same heirs, shares total 100%', () => {
    const ok = VISION_SAMPLES['notarized-estate-sample'].groundTruth;
    const short = VISION_SAMPLES['notarized-estate-short-notice'].groundTruth;
    if (ok.target !== 'PB4_NOTARIZED' || short.target !== 'PB4_NOTARIZED') throw new Error('wrong target');
    const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000;
    expect(days(ok.noticeStartDate, ok.notarizedDate)).toBe(18);
    expect(days(short.noticeStartDate, short.notarizedDate)).toBe(8);
    expect(short.heirs).toEqual(ok.heirs);
    expect(ok.heirs.reduce((sum, h) => sum + h.sharePercent, 0)).toBe(100);
  });

  // The deterministic fallback provider and the registry must tell the same story.
  it.each<[VisionSampleId, string]>([
    ['fake-bill-edited', 'Extract transaction ID, claimed amount in VND, and visual tampering indicators.'],
    ['napas-timeout-bill', 'Bill NAPAS timeout: extract transaction ID and claimed amount.'],
  ])('%s ground truth matches the fallback canned bill OCR', async (id, prompt) => {
    const canned = await fallback.analyzeImage<{ extractedTxnId: string; claimedAmountVnd: number }>(PNG, 'image/png', prompt, {});
    expect(VISION_SAMPLES[id].groundTruth).toEqual({
      target: 'PB2_BILL',
      txnId: canned.extractedTxnId,
      claimedAmountVnd: canned.claimedAmountVnd,
    });
  });

  it('death-certificate-sample ground truth matches the fallback canned estate OCR', async () => {
    const canned = await fallback.analyzeImage<{
      subjectRef: string;
      deathDate: string;
      fullName: string;
      dateOfBirth: string;
      nationalId: string;
      hometown: string;
      placeOfDeath: string;
    }>(
      PNG,
      'image/png',
      'Estate OCR for DEATH_CERTIFICATE (giấy chứng tử)',
      {},
    );
    expect(VISION_SAMPLES['death-certificate-sample'].groundTruth).toEqual({
      target: 'PB4_DEATH_CERT',
      subjectRef: canned.subjectRef,
      deathDate: canned.deathDate,
      fullName: canned.fullName,
      dateOfBirth: canned.dateOfBirth,
      nationalId: canned.nationalId,
      hometown: canned.hometown,
      placeOfDeath: canned.placeOfDeath,
    });
  });

  it('notarized-estate-sample ground truth matches the fallback canned notarized OCR', async () => {
    const canned = await fallback.analyzeImage<{
      subjectRef: string;
      noticeStartDate: string;
      notarizedDate: string;
      heirs: Array<{ fullName: string; nationalId: string; sharePercent: number }>;
    }>(PNG, 'image/png', 'Estate OCR for NOTARIZED_HEIR_AGREEMENT', {});
    expect(VISION_SAMPLES['notarized-estate-sample'].groundTruth).toEqual({
      target: 'PB4_NOTARIZED',
      subjectRef: canned.subjectRef,
      noticeStartDate: canned.noticeStartDate,
      notarizedDate: canned.notarizedDate,
      heirs: canned.heirs,
    });
  });
});
