import type { VisionSampleId, VisionTarget } from './types/api';

/** UI catalog of the 1-click synthetic OCR samples (`public/samples/<id>.png`). Ground truth stays server-side. */
export interface VisionSampleInfo {
  id: VisionSampleId;
  target: VisionTarget;
  /** Vietnamese button label. */
  label: string;
  /** URL served by the app (`/samples/<id>.png`). */
  publicPath: string;
}

export const VISION_SAMPLE_CATALOG: readonly VisionSampleInfo[] = [
  { id: 'fake-bill-edited', target: 'PB2_BILL', label: 'Mẫu 1: Bill giả (Fake Bill)', publicPath: '/samples/fake-bill-edited.png' },
  {
    id: 'napas-timeout-bill',
    target: 'PB2_BILL',
    label: 'Mẫu 2: Bill thật kẹt NAPAS 68',
    publicPath: '/samples/napas-timeout-bill.png',
  },
  {
    id: 'death-certificate-sample',
    target: 'PB4_DEATH_CERT',
    label: 'Giấy chứng tử (mẫu)',
    publicPath: '/samples/death-certificate-sample.png',
  },
  {
    id: 'notarized-estate-sample',
    target: 'PB4_NOTARIZED',
    label: 'Văn bản công chứng — đủ 15 ngày niêm yết',
    publicPath: '/samples/notarized-estate-sample.png',
  },
  {
    id: 'notarized-estate-short-notice',
    target: 'PB4_NOTARIZED',
    label: 'Văn bản công chứng — chưa đủ 15 ngày (Điều 59)',
    publicPath: '/samples/notarized-estate-short-notice.png',
  },
];

export function samplesForTarget(target: VisionTarget): VisionSampleInfo[] {
  return VISION_SAMPLE_CATALOG.filter((s) => s.target === target);
}
