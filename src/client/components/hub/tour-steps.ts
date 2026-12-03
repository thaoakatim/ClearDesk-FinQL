import type { PlaybookType, ScenarioId } from '@shared/types';
// Relative on purpose: tests load this module under tsconfig.server.json, which has no `@client/*` path.
import { getSteps } from '../../navigation/playbook-steps';
import type { FinqlIntentQuickTest } from '../../navigation/hub-intent';
import { QUICK_ACTION_LABELS, ROLE_NAMES, TAB_LABELS } from '../../lib/copy/terms';
import { FINQL_QUICK_TESTS } from '../copilot/finql-quick-tests';
import { SCENARIO_OPTIONS } from './scenario-catalog';

/**
 * The 5-step walkthrough for the exam judges ("Hướng dẫn chấm thi"), written in plain Vietnamese. Pure data: the sheet
 * `GuidedTourSheet.tsx` shows it, tests/client-tour-steps.test.ts checks it.
 *
 * The names a step quotes (a sample ticket, a screen, a test button, a role) are read from the lists the screens
 * themselves use, so a renamed button or sample cannot leave the guide pointing at a name that no longer exists.
 */

/** Where a tour step sends the user. The hub wires each one to a sheet or a tab. */
export type TourAction =
  | { kind: 'scenarios' }
  | { kind: 'finql'; quickTest: FinqlIntentQuickTest }
  | { kind: 'profile' };

export interface TourStep {
  /** Internal id: the checkbox state of the guide is stored under it, so it never changes. */
  id: string;
  title: string;
  /** What to do (Vietnamese, imperative). */
  instruction: string;
  /** What the user should see when it worked. */
  expected: string;
  action: TourAction;
  actionLabel: string;
}

function sampleTicket(id: ScenarioId): string {
  const option = SCENARIO_OPTIONS.find((o) => o.id === id);
  if (!option) throw new Error(`Unknown sample ticket ${id}`);
  return `“${option.label}”`;
}

function screen(playbook: PlaybookType, stepId: string): string {
  const step = getSteps(playbook).find((s) => s.id === stepId);
  if (!step) throw new Error(`Unknown screen ${stepId}`);
  return `“${step.title}”`;
}

const TRY_DELETE = `“${FINQL_QUICK_TESTS.delete.label}”`;
const TRY_OUT_OF_SCOPE = `“${FINQL_QUICK_TESTS.nd13.label}”`;
const FIRST_ROLE = `“${ROLE_NAMES.CSKH_TIER1}”`;
const SECOND_ROLE = `“${ROLE_NAMES.RISK_OPS_TIER2}”`;

/** The 5 demo steps of requirement 2.8, in the order a judge runs them. */
export const TOUR_STEPS: readonly TourStep[] = [
  {
    id: 'pb1-handoff',
    title: 'Hợp nhất ví và để khách xác thực số điện thoại mới',
    instruction: `Nạp ticket mẫu ${sampleTicket('duplicate-clean')}. Ở màn ${screen('PLAYBOOK_1_CONSOLIDATION', 'policy-approval')}, bấm ký duyệt. Sang màn ${screen('PLAYBOOK_1_CONSOLIDATION', 'saga-handoff')}, mở màn hình dành cho khách rồi nhập số điện thoại mới và mã OTP.`,
    expected:
      'Các bước thực hiện chạy xong, và khi khách xác thực thì ticket hoàn tất. Thử bấm nút mô phỏng hết hạn để xem hệ thống hoàn lại các bước đã làm như ban đầu.',
    action: { kind: 'scenarios' },
    actionLabel: QUICK_ACTION_LABELS.scenarios,
  },
  {
    id: 'finql-blocks',
    title: 'FinQL Console chặn lệnh xóa dữ liệu và việc xem ngoài ticket',
    instruction: `Mở một ticket, vào tab ${TAB_LABELS.FINQL_CHAT}, chọn FinQL Console rồi bấm ${TRY_DELETE} và ${TRY_OUT_OF_SCOPE}.`,
    expected:
      'Cả hai lệnh đều bị từ chối kèm lời giải thích dễ hiểu. Lần thử xem dữ liệu ngoài ticket được ghi vào Audit log để bộ phận bảo mật xem lại.',
    action: { kind: 'finql', quickTest: 'delete' },
    actionLabel: 'Mở FinQL Console',
  },
  {
    id: 'persona-mask',
    title: 'Đổi vai trò để thấy thông tin được che hoặc hiện đủ',
    instruction: `Ở tab ${TAB_LABELS.PROFILE}, đổi từ ${FIRST_ROLE} sang ${SECOND_ROLE}, rồi mở lại cùng một ticket để so sánh.`,
    expected: `${ROLE_NAMES.CSKH_TIER1} thấy số CCCD và số điện thoại đã che. ${ROLE_NAMES.RISK_OPS_TIER2} thấy đầy đủ, và Audit log ghi lại việc xem này cùng việc đổi vai trò.`,
    action: { kind: 'profile' },
    actionLabel: 'Đổi vai trò ngay',
  },
  {
    id: 'pb4-phases',
    title: 'Thừa kế ví: tạm khóa ví rồi chi trả',
    instruction: `Nạp ticket mẫu ${sampleTicket('estate-phase1-postmortem-fraud')} và ký duyệt để tạm khóa ví. Sau đó quét OCR và xác nhận văn bản công chứng (đã niêm yết đủ 15 ngày), để ${ROLE_NAMES.CSKH_TIER1} trình rồi ${ROLE_NAMES.RISK_OPS_TIER2} ký duyệt chi trả.`,
    expected:
      'Ví của người đã mất được tạm khóa (có thể mở lại) và văn bản gửi gia đình được soạn sẵn. Khi chi trả xong, ví được đóng và số tiền chi trả không vượt quá Di sản Ròng.',
    action: { kind: 'scenarios' },
    actionLabel: QUICK_ACTION_LABELS.scenarios,
  },
  {
    id: 'pb2-pb3',
    title: 'Tra soát bill giả và chặn tiền lừa đảo',
    instruction: `Nạp ticket mẫu ${sampleTicket('fake-bill-napas-timeout')} và chọn ảnh bill giả mẫu để quét OCR. Sau đó nạp ticket mẫu ${sampleTicket('scam-3hop')} và để ${ROLE_NAMES.RISK_OPS_TIER2} xác nhận khóa các ví nhận tiền.`,
    expected:
      'Bill giả được báo là không có trong sổ cái. Các ví nghi vấn bị khóa chiều tiền ra, còn ví của nạn nhân không bị ảnh hưởng.',
    action: { kind: 'scenarios' },
    actionLabel: QUICK_ACTION_LABELS.scenarios,
  },
];
