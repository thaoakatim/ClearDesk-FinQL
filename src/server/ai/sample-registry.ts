import path from 'node:path';
import type { VisionOcrFields, VisionSampleId } from '@shared/types';
import { VISION_SAMPLE_CATALOG, type VisionSampleInfo } from '@shared/vision-samples';

/**
 * O1: allowlist of 1-click OCR samples with their ground truth (100% synthetic data). The images in
 * `public/samples/` must show exactly these values (HM-8 review). In fallback mode a sample returns
 * this ground truth as `ocrMode: 'SAMPLE_CANNED'`; with a real model it is the reference the model's
 * reading is compared against (`sampleCheck`).
 */
export interface VisionSampleEntry extends VisionSampleInfo {
  groundTruth: VisionOcrFields;
  /** Tampering score reported with the canned result. */
  visualAnomalyScore: number;
  /** Display-only note for the canned result. */
  notes: string;
}

const HEIRS: Extract<VisionOcrFields, { target: 'PB4_NOTARIZED' }>['heirs'] = [
  { fullName: 'Võ Thị Lan', nationalId: '079165001201', sharePercent: 60 },
  { fullName: 'Võ Minh Khôi', nationalId: '079192001202', sharePercent: 40 },
];

const GROUND_TRUTH: Readonly<Record<VisionSampleId, Omit<VisionSampleEntry, keyof VisionSampleInfo>>> = {
  'fake-bill-edited': {
    groundTruth: { target: 'PB2_BILL', txnId: 'TXN-FAKE-999999', claimedAmountVnd: 500_000 },
    visualAnomalyScore: 84,
    notes: 'Ảnh mẫu: nghi vấn chỉnh sửa font số tiền và mã giao dịch — kết luận phải dựa trên Sổ cái.',
  },
  'napas-timeout-bill': {
    groundTruth: { target: 'PB2_BILL', txnId: 'TXN-NAPAS-TIMEOUT-881', claimedAmountVnd: 320_000 },
    visualAnomalyScore: 12,
    notes: 'Ảnh mẫu: biên lai hợp lệ, cần đối chiếu cổng NAPAS.',
  },
  'death-certificate-sample': {
    groundTruth: {
      target: 'PB4_DEATH_CERT',
      subjectRef: 'CIF-ESTATE-001',
      deathDate: '2026-11-18',
      fullName: 'Võ Văn Thịnh',
      dateOfBirth: '1960-05-14',
      nationalId: '079160009001',
      hometown: 'Phường Bến Thành, Quận 1, Thành phố Hồ Chí Minh',
      placeOfDeath: 'Thành phố Hồ Chí Minh',
    },
    visualAnomalyScore: 8,
    notes: 'Ảnh mẫu: Giấy chứng tử đọc đủ trường bắt buộc.',
  },
  // 2026-11-19 → 2026-12-07 = 18 days of public notice (Điều 59 Luật Công chứng 2024: >= 15).
  'notarized-estate-sample': {
    groundTruth: {
      target: 'PB4_NOTARIZED',
      subjectRef: 'CIF-ESTATE-001',
      noticeStartDate: '2026-11-19',
      notarizedDate: '2026-12-07',
      heirs: HEIRS,
    },
    visualAnomalyScore: 6,
    notes: 'Ảnh mẫu: Văn bản thỏa thuận phân chia di sản đã công chứng, đủ 15 ngày niêm yết.',
  },
  // 2026-11-19 → 2026-11-27 = 8 days: Phase 2 must be blocked with ERR_LEGAL_NOTICE_UNDER_15D.
  'notarized-estate-short-notice': {
    groundTruth: {
      target: 'PB4_NOTARIZED',
      subjectRef: 'CIF-ESTATE-001',
      noticeStartDate: '2026-11-19',
      notarizedDate: '2026-11-27',
      heirs: HEIRS,
    },
    visualAnomalyScore: 6,
    notes: 'Ảnh mẫu: Văn bản công chứng khi mới niêm yết 8 ngày (chưa đủ 15 ngày).',
  },
};

export const VISION_SAMPLES: Readonly<Record<VisionSampleId, VisionSampleEntry>> = Object.fromEntries(
  VISION_SAMPLE_CATALOG.map((info) => [info.id, { ...info, ...GROUND_TRUTH[info.id] }]),
) as Record<VisionSampleId, VisionSampleEntry>;

/** Allowlist lookup (own keys only): `../x`, `constructor` or any unknown id returns null. */
export function getVisionSample(sampleId: string): VisionSampleEntry | null {
  return Object.hasOwn(VISION_SAMPLES, sampleId) ? VISION_SAMPLES[sampleId as VisionSampleId] : null;
}

/** Absolute path of a registered sample image. Built from the registry entry, never from user input. */
export function sampleFilePath(entry: VisionSampleInfo, publicDir: string = path.resolve(process.cwd(), 'public')): string {
  return path.join(publicDir, 'samples', `${entry.id}.png`);
}
