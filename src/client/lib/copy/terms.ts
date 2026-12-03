import type { PlaybookType, StaffRole, TicketSeverity, TicketStatus } from '@shared/types';

/**
 * Plain-Vietnamese display terms of the staff UI (plan 05, section 2). Pure strings: no React, no DOM.
 * Only type imports, because tests/client-hub-search.test.ts loads this file through hub-logic.ts under
 * tsconfig.server.json (which has no `@client/*` path).
 *
 * Kept on purpose, never translated: ticket, Tasks, Audit log, OCR, FinQL Console, Nova Lite.
 * tests/client-copy-guard.test.ts scans this folder for the banned technical words.
 */

/* ------------------------------------------------------------------ bottom navigation */

/** Same ids as `HubTab` in navigation-context.tsx. The internal id `FINQL_CHAT` stays; only its text changed. */
export type HubTabId = 'HOME' | 'FINQL_CHAT' | 'PROFILE';

export const TAB_LABELS: Readonly<Record<HubTabId, string>> = {
  HOME: 'Trang chủ',
  FINQL_CHAT: 'Trợ lý',
  PROFILE: 'Tôi',
};

/** Screen-reader names of the tabs: the label plus what the tab holds. */
export const TAB_ARIA_LABELS: Readonly<Record<HubTabId, string>> = {
  HOME: 'Trang chủ: các chức năng vận hành',
  FINQL_CHAT: 'Trợ lý: hỏi trợ lý, FinQL Console và Tasks & Audit log',
  PROFILE: 'Tôi: vai trò và phiên làm việc',
};

export const NAV_ARIA_LABEL = 'Điều hướng chính';

/* ------------------------------------------------------------------ workflows and feature tiles */

/** What each workflow is called on screen. */
export const PLAYBOOK_NAMES: Readonly<Record<PlaybookType, string>> = {
  PLAYBOOK_1_CONSOLIDATION: 'Hợp nhất ví',
  PLAYBOOK_2_RECONCILE: 'Tra soát giao dịch',
  PLAYBOOK_3_SCAM_FREEZE: 'Chặn tiền lừa đảo',
  PLAYBOOK_4_ESTATE: 'Thừa kế ví',
};

/** One sentence on what each workflow does. The "Tóm tắt ticket" box shows it when a workflow opens. */
export const PLAYBOOK_ROLE_LINE: Readonly<Record<PlaybookType, string>> = {
  PLAYBOOK_1_CONSOLIDATION: 'Gộp hai ví cùng một chủ rồi cho khách xác thực số điện thoại mới.',
  PLAYBOOK_2_RECONCILE: 'Đối chiếu giao dịch với sổ cái, ví, NAPAS và cửa hàng để tìm bill giả hoặc tiền kẹt.',
  PLAYBOOK_3_SCAM_FREEZE: 'Truy vết dòng tiền và chặn các ví nhận tiền lừa đảo.',
  PLAYBOOK_4_ESTATE: 'Tạm khóa ví của người đã mất, thẩm định văn bản thừa kế rồi chi trả cho người thừa kế.',
};

/** The two groups of screens of the inheritance workflow. The wizard sub-header shows the group of the open screen. */
export const ESTATE_GROUP_LABELS = {
  protect: 'Tạm khóa ví để bảo vệ di sản',
  payout: 'Chi trả thừa kế',
} as const;

/** Ids of the 8 Home tiles. `pb1` to `pb4` are internal ids and never shown. */
export type FeatureTileKey = 'pb1' | 'pb2' | 'pb3' | 'pb4' | 'handoff' | 'insider' | 'scenarios' | 'audit';

/** Tile names only: the tiles have no description line. */
export const FEATURE_TITLES: Readonly<Record<FeatureTileKey, string>> = {
  pb1: PLAYBOOK_NAMES.PLAYBOOK_1_CONSOLIDATION,
  pb2: PLAYBOOK_NAMES.PLAYBOOK_2_RECONCILE,
  pb3: PLAYBOOK_NAMES.PLAYBOOK_3_SCAM_FREEZE,
  pb4: PLAYBOOK_NAMES.PLAYBOOK_4_ESTATE,
  handoff: 'Khách xác thực SĐT mới',
  insider: 'Bảo vệ dữ liệu khách',
  scenarios: 'Nạp ticket mẫu',
  audit: 'Tasks & Audit log',
};

/** Accent badge on a new tile. */
export const FEATURE_NEW_BADGE = 'MỚI';

/* ------------------------------------------------------------------ quick actions */

export type QuickActionKey = 'scenarios' | 'scan' | 'finql' | 'audit';

export const QUICK_ACTIONS_HEADING = 'Thao tác nhanh';

export const QUICK_ACTION_LABELS: Readonly<Record<QuickActionKey, string>> = {
  scenarios: 'Nạp ticket mẫu',
  scan: 'Quét giấy tờ (OCR)',
  finql: 'FinQL Console',
  audit: 'Tasks & Audit log',
};

export const QUICK_ACTION_ARIA_LABELS: Readonly<Record<QuickActionKey, string>> = {
  scenarios: 'Nạp ticket mẫu: chọn một tình huống mẫu để thử',
  scan: 'Quét giấy tờ (OCR): chọn bill hoặc giấy tờ thừa kế',
  finql: 'FinQL Console: thử chặn truy vấn ngoài phạm vi ticket',
  audit: 'Tasks & Audit log: xem công việc và nhật ký của ticket đang mở',
};

/* ------------------------------------------------------------------ tickets */

export type SeverityLabel = 'Khẩn cấp' | 'Cao' | 'Thường';

/** Priority of a ticket, replacing the old P0, P1 and P2. */
export const SEVERITY_LABELS: Readonly<Record<TicketSeverity, SeverityLabel>> = {
  P0_SCAM_FREEZE: 'Khẩn cấp',
  P1_CONSOLIDATION: 'Cao',
  P1_MONEY_STUCK: 'Cao',
  P2_ESTATE_SETTLEMENT: 'Thường',
};

/** Where a ticket stands, in words a back-office clerk uses. */
export const TICKET_STATUS_LABELS: Readonly<Record<TicketStatus, string>> = {
  OPEN: 'Mới tạo',
  INVESTIGATING: 'Đang kiểm tra',
  WAITING_HUMAN: 'Chờ duyệt',
  WAITING_CUSTOMER: 'Chờ khách',
  RESOLVED: 'Đã xử lý',
  ESCALATED: 'Đã chuyển cấp',
};

/* ------------------------------------------------------------------ workflow frame */

/** The assistant is called "Trợ lý" on the bottom tab, on the wizard button and on its side panel. */
export const ASSISTANT_LABEL = 'Trợ lý';

/** Name of the box that sums up the open ticket, and of the corner card it folds into. */
export const TICKET_SUMMARY_LABEL = 'Tóm tắt ticket';

/* ------------------------------------------------------------------ AI status */

/** Text of the AI status pill. `bedrock` is shown as Nova Lite; any other provider counts as the built-in backup. */
export const AI_LABELS = {
  bedrock: 'Nova Lite',
  gemini: 'Gemini',
  fallback: 'AI dự phòng',
  offline: 'Mất kết nối',
  checking: 'Đang kiểm tra',
} as const;

/* ------------------------------------------------------------------ staff roles */

export const ROLE_NAMES: Readonly<Record<StaffRole, string>> = {
  CSKH_TIER1: 'HTKH tuyến dưới',
  RISK_OPS_TIER2: 'Risk Ops Hội sở',
};

/** One short line on what the role may see. */
export const ROLE_HINTS: Readonly<Record<StaffRole, string>> = {
  CSKH_TIER1: 'Xem thông tin đã che',
  RISK_OPS_TIER2: 'Xem đầy đủ, có ghi Audit log',
};
