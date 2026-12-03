import type { PlaybookType, ScenarioId } from '@shared/types';
// Relative on purpose: tests/client-hub-search.test.ts compiles this file under tsconfig.server.json, which has no `@client/*` path.
import { PLAYBOOK_NAMES } from '../../lib/copy/terms';

/** Tone of the workflow pill on a scenario row (a subset of `PillTone`). */
export type ScenarioGroupTone = 'brand' | 'info' | 'danger';

export interface ScenarioOption {
  id: ScenarioId;
  playbook: PlaybookType;
  /** Plain name of the workflow the scenario exercises, for example `Hợp nhất ví`. */
  group: string;
  groupTone: ScenarioGroupTone;
  label: string;
  description: string;
}

/** The record type makes the compiler fail when `ScenarioId` gains a value that has no label here. */
const SCENARIO_META: Record<ScenarioId, { playbook: PlaybookType; label: string; description: string }> = {
  'duplicate-clean': {
    playbook: 'PLAYBOOK_1_CONSOLIDATION',
    label: 'Hai ví cùng một người',
    description: 'Ký duyệt hợp nhất hai ví, sau đó khách xác thực SĐT mới.',
  },
  'duplicate-paylater-blocker': {
    playbook: 'PLAYBOOK_1_CONSOLIDATION',
    label: 'Ví còn dư nợ Ví Trả Sau',
    description: 'Điều kiện bắt buộc chưa đạt: ví nguồn còn dư nợ Ví Trả Sau nên không hợp nhất được.',
  },
  'duplicate-ato-scam': {
    playbook: 'PLAYBOOK_1_CONSOLIDATION',
    label: 'Nghi bị chiếm đoạt tài khoản',
    description: 'Nguy cơ chiếm đoạt tài khoản 94%, chuyển sang chặn tiền lừa đảo.',
  },
  'saga-rollback-fault': {
    playbook: 'PLAYBOOK_1_CONSOLIDATION',
    label: 'Lỗi ở bước thứ 3',
    description: 'Giả lập lỗi ở bước 3 để xem hệ thống hoàn lại như ban đầu các bước đã làm, theo thứ tự ngược.',
  },
  'fake-bill-napas-timeout': {
    playbook: 'PLAYBOOK_2_RECONCILE',
    label: 'Bill giả mạo, NAPAS quá hạn',
    description: 'Bill nghi bị chỉnh sửa và giao dịch NAPAS quá thời gian chờ. Đối chiếu 3 bên: Ví, NAPAS, cửa hàng.',
  },
  'scam-3hop': {
    playbook: 'PLAYBOOK_3_SCAM_FREEZE',
    label: 'Tiền lừa đảo qua 3 ví',
    description: 'Truy vết dòng tiền qua 3 ví và khóa chiều tiền ra của các ví nghi vấn.',
  },
  'estate-phase1-postmortem-fraud': {
    playbook: 'PLAYBOOK_4_ESTATE',
    label: 'Tạm khóa ví để bảo vệ di sản',
    description: 'Giấy chứng tử, cảnh báo có người rút tiền sau khi chủ ví mất, tạm khóa ví.',
  },
  'estate-phase2-notarized-settle': {
    playbook: 'PLAYBOOK_4_ESTATE',
    label: 'Chi trả thừa kế',
    description: 'Văn bản công chứng, kiểm tra pháp lý rồi chi trả Di sản Ròng cho người thừa kế.',
  },
};

/** Display order of the picker. */
export const SCENARIO_ORDER: readonly ScenarioId[] = [
  'duplicate-clean',
  'duplicate-paylater-blocker',
  'duplicate-ato-scam',
  'saga-rollback-fault',
  'fake-bill-napas-timeout',
  'scam-3hop',
  'estate-phase1-postmortem-fraud',
  'estate-phase2-notarized-settle',
];

const GROUP_TONE: Record<PlaybookType, ScenarioGroupTone> = {
  PLAYBOOK_1_CONSOLIDATION: 'brand',
  PLAYBOOK_2_RECONCILE: 'info',
  PLAYBOOK_3_SCAM_FREEZE: 'danger',
  PLAYBOOK_4_ESTATE: 'brand',
};

export const SCENARIO_OPTIONS: readonly ScenarioOption[] = SCENARIO_ORDER.map((id) => {
  const meta = SCENARIO_META[id];
  return {
    id,
    playbook: meta.playbook,
    group: PLAYBOOK_NAMES[meta.playbook],
    groupTone: GROUP_TONE[meta.playbook],
    label: meta.label,
    description: meta.description,
  };
});
