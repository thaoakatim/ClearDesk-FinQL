import type { PlaybookType } from '@shared/types';
// Relative on purpose: tests/client-navigation.test.ts compiles this file under tsconfig.server.json, which has no `@client/*` path.
import { ESTATE_GROUP_LABELS, PLAYBOOK_NAMES } from '../lib/copy/terms';

/**
 * Step lists of the 4 workflow wizards (docs/ui-design-system.md §4.3, requirements 4.1 to 4.4).
 * Pure data, no React: shared by the navigation context, the wizard frame and unit tests.
 *
 * Names follow plan 05, section 2 (plain Vietnamese, no PB1 to PB4, no "Pha"). PB1 has 4 steps, PB2 3, PB3 3
 * (plan 05 task 11 adds a fourth) and PB4 4. PB4 runs both legal phases on the SAME run: steps 1-2 are the reversible
 * wallet hold (group `protect`) and steps 3-4 are the inheritance payout (group `payout`).
 */

export interface PlaybookStep<Id extends string = string> {
  /** Stable machine id, used by `renderStepBody(playbook, stepId, detail)`. */
  readonly id: Id;
  /** Name of the screen: the second line of the wizard sub-header, the action bar and aria labels. */
  readonly title: string;
  /** One plain sentence on what the screen is for. The sub-header shows it as a tooltip. */
  readonly subtitle: string;
  /** PB4 only: name of the group of screens this one belongs to. The sub-header shows it in front of `title`. */
  readonly group?: string;
}

export const PB1_STEP_IDS = ['case-summary', 'policy-approval', 'saga-handoff', 'final-result'] as const;
export const PB2_STEP_IDS = ['bill-vision', 'reconcile-approval', 'saga-audit'] as const;
export const PB3_STEP_IDS = ['scam-intake', 'money-trail', 'freeze-scope', 'saga-incident'] as const;
export const PB4_STEP_IDS = ['estate-intake', 'estate-hold', 'estate-notary', 'estate-settle'] as const;

export type Pb1StepId = (typeof PB1_STEP_IDS)[number];
export type Pb2StepId = (typeof PB2_STEP_IDS)[number];
export type Pb3StepId = (typeof PB3_STEP_IDS)[number];
export type Pb4StepId = (typeof PB4_STEP_IDS)[number];
export type PlaybookStepId = Pb1StepId | Pb2StepId | Pb3StepId | Pb4StepId;

const PB1_STEPS: readonly PlaybookStep<Pb1StepId>[] = [
  {
    id: 'case-summary',
    title: 'Thông tin ticket',
    subtitle: 'So sánh hai ví và độ khớp danh tính của khách',
  },
  {
    id: 'policy-approval',
    title: 'Xem xét và ký duyệt',
    subtitle: 'Kết quả kiểm tra điều kiện và quyết định của nhân viên',
  },
  {
    id: 'saga-handoff',
    title: 'Thực hiện và khách xác thực',
    subtitle: 'Tiến độ thực hiện và bước khách xác thực SĐT mới',
  },
  {
    id: 'final-result',
    title: 'Kết quả',
    subtitle: 'Kết quả cuối cùng và Audit log',
  },
];

const PB2_STEPS: readonly PlaybookStep<Pb2StepId>[] = [
  {
    id: 'bill-vision',
    title: 'Quét ảnh bill (OCR)',
    subtitle: 'Đọc ảnh bill bằng OCR rồi nhân viên xác nhận thông tin',
  },
  {
    id: 'reconcile-approval',
    title: 'Đối chiếu 3 bên và duyệt',
    subtitle: 'So sổ cái, ví, NAPAS và cửa hàng rồi ký duyệt',
  },
  {
    id: 'saga-audit',
    title: 'Kết quả',
    subtitle: 'Tiến độ thực hiện và Audit log',
  },
];

const PB3_STEPS: readonly PlaybookStep<Pb3StepId>[] = [
  {
    id: 'scam-intake',
    title: 'Tiếp nhận báo lừa đảo',
    subtitle: 'Ghi nhận thông tin cuộc gọi hoặc yêu cầu khách gửi',
  },
  {
    id: 'money-trail',
    title: 'Truy vết dòng tiền',
    subtitle: 'Sơ đồ dòng tiền qua nhiều tầng ví nhận',
  },
  {
    id: 'freeze-scope',
    title: 'Xác nhận phong tỏa',
    subtitle: 'Danh sách ví bị khóa chiều tiền ra, Risk Ops Hội sở xác nhận',
  },
  {
    id: 'saga-incident',
    title: 'Kết quả và Audit log',
    subtitle: 'Tiến độ khóa ví và biên bản sự cố',
  },
];

const PB4_STEPS: readonly PlaybookStep<Pb4StepId>[] = [
  {
    id: 'estate-intake',
    title: 'Tiếp nhận và xác minh giấy chứng tử',
    subtitle: 'Giấy chứng tử, cảnh báo rút tiền sau khi mất và các khoản nghĩa vụ',
    group: ESTATE_GROUP_LABELS.protect,
  },
  {
    id: 'estate-hold',
    title: 'Tạm khóa ví và thông báo gia đình',
    subtitle: 'Tạm khóa ví (có thể mở lại) và văn bản gửi gia đình',
    group: ESTATE_GROUP_LABELS.protect,
  },
  {
    id: 'estate-notary',
    title: 'Thẩm định văn bản thừa kế',
    subtitle: 'Văn bản công chứng và kiểm tra pháp lý (Điều 59, 615, 650–651)',
    group: ESTATE_GROUP_LABELS.payout,
  },
  {
    id: 'estate-settle',
    title: 'Duyệt chi trả và đóng ví',
    subtitle: 'HTKH tuyến dưới trình, Risk Ops Hội sở ký duyệt, chi trả không hoàn lại được',
    group: ESTATE_GROUP_LABELS.payout,
  },
];

const STEPS_BY_PLAYBOOK: Readonly<Record<PlaybookType, readonly PlaybookStep[]>> = {
  PLAYBOOK_1_CONSOLIDATION: PB1_STEPS,
  PLAYBOOK_2_RECONCILE: PB2_STEPS,
  PLAYBOOK_3_SCAM_FREEZE: PB3_STEPS,
  PLAYBOOK_4_ESTATE: PB4_STEPS,
};

export function getSteps(playbook: PlaybookType): readonly PlaybookStep[] {
  return STEPS_BY_PLAYBOOK[playbook];
}

export function getStepCount(playbook: PlaybookType): number {
  return STEPS_BY_PLAYBOOK[playbook].length;
}

/** Step at `index`, or null when the index is out of range. */
export function getStep(playbook: PlaybookType, index: number): PlaybookStep | null {
  return STEPS_BY_PLAYBOOK[playbook][index] ?? null;
}

/** Index of a step id inside the playbook, or -1 when the id belongs to another playbook. */
export function indexOfStep(playbook: PlaybookType, stepId: string): number {
  return STEPS_BY_PLAYBOOK[playbook].findIndex((s) => s.id === stepId);
}

/** Keeps a step index inside `[0, stepCount - 1]`; non-finite input falls back to the first step. */
export function clampStepIndex(playbook: PlaybookType, index: number): number {
  if (!Number.isFinite(index)) return 0;
  return Math.min(Math.max(Math.trunc(index), 0), getStepCount(playbook) - 1);
}

export interface PlaybookLabel {
  /** Short display name used in tiles and chips, e.g. `Hợp nhất ví`. */
  readonly shortName: string;
  /** Full display name, e.g. `Hợp nhất ví`. The wizard sub-header shows it. Today it equals `shortName`. */
  readonly name: string;
}

export const PLAYBOOK_LABELS: Readonly<Record<PlaybookType, PlaybookLabel>> = {
  PLAYBOOK_1_CONSOLIDATION: {
    shortName: PLAYBOOK_NAMES.PLAYBOOK_1_CONSOLIDATION,
    name: PLAYBOOK_NAMES.PLAYBOOK_1_CONSOLIDATION,
  },
  PLAYBOOK_2_RECONCILE: {
    shortName: PLAYBOOK_NAMES.PLAYBOOK_2_RECONCILE,
    name: PLAYBOOK_NAMES.PLAYBOOK_2_RECONCILE,
  },
  PLAYBOOK_3_SCAM_FREEZE: {
    shortName: PLAYBOOK_NAMES.PLAYBOOK_3_SCAM_FREEZE,
    name: PLAYBOOK_NAMES.PLAYBOOK_3_SCAM_FREEZE,
  },
  PLAYBOOK_4_ESTATE: {
    shortName: PLAYBOOK_NAMES.PLAYBOOK_4_ESTATE,
    name: PLAYBOOK_NAMES.PLAYBOOK_4_ESTATE,
  },
};

/** Display order of the playbooks on the hub. */
export const PLAYBOOK_ORDER: readonly PlaybookType[] = [
  'PLAYBOOK_1_CONSOLIDATION',
  'PLAYBOOK_2_RECONCILE',
  'PLAYBOOK_3_SCAM_FREEZE',
  'PLAYBOOK_4_ESTATE',
];
