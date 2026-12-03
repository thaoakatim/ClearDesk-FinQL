import type { BankToken, IdentityClusterAccount, PolicyEvaluationResult } from '@shared/types';
// Relative on purpose: tests load this module under tsconfig.server.json, which has no `@client/*` path.
import { formatVnd } from '../../../../lib/format';
import { MATCH_SCORE_THRESHOLD, type MatchScoreResult } from '../../../case/playbooks/match-score';

/**
 * Pure presentation helpers for PB1 Screen 1 & Screen 2 (no React, no DOM; unit-tested in
 * `tests/client-pb1-steps.test.ts`). Formats wallet signals, check items and customer handoff guidance
 * in plain Vietnamese without leaking banned engineering terms.
 */

export interface MatchVerdict {
  title: string;
  conclusion: string;
  tone: 'success' | 'warning' | 'neutral';
  formulaHint: string;
}

export function buildMatchVerdict(match: MatchScoreResult): MatchVerdict {
  const formulaHint = `Cộng điểm theo 5 dấu hiệu giữa hai ví: cùng mã khách 40đ, CCCD/CMND 25đ, họ tên 15đ, thiết bị 10đ, SĐT 10đ. Trên ${MATCH_SCORE_THRESHOLD}% được xem là cùng một người.`;
  if (!match.applicable) {
    return {
      title: 'Độ khớp',
      conclusion: 'Chưa đủ cặp ví để so sánh',
      tone: 'neutral',
      formulaHint,
    };
  }
  return {
    title: 'Độ khớp',
    conclusion: match.aboveThreshold ? 'Rất có thể cùng một người' : 'Chưa đủ chắc chắn',
    tone: match.aboveThreshold ? 'success' : 'warning',
    formulaHint,
  };
}

/** Human-readable label for a linked bank card/account token, e.g. "VCB ****1234 (đang dùng)". */
export function bankTokenLabel(token: Pick<BankToken, 'bank_code' | 'bank_account_no' | 'status'>): string {
  const digits = token.bank_account_no.replace(/\D/g, '');
  const tail = digits.length >= 4 ? digits.slice(-4) : token.bank_account_no.slice(-4);
  const masked = tail ? `****${tail}` : '****';
  const stateLabel = token.status === 'ACTIVE' ? 'đang dùng' : 'đã hủy';
  return `${token.bank_code} ${masked} (${stateLabel})`;
}

/** Interprets either a Tier-1 masked device string (`NEW_DEVICE: true (ANOMALY)`) or raw fingerprint. */
export function describeDevice(deviceFingerprint: string): { label: string; suspicious: boolean } {
  const suspicious = /NEW_DEVICE:\s*true|ANOMALY|rogue|emulator|mule/i.test(deviceFingerprint);
  return suspicious
    ? { label: 'Thiết bị lạ', suspicious: true }
    : { label: 'Bình thường', suspicious: false };
}

export type CheckItemLevel = 'normal' | 'attention' | 'blocker';

export interface Pb1CheckItem {
  id: string;
  text: string;
  level: CheckItemLevel;
}

/** Derives concrete verification items for CSKH staff from the wallets and policy evaluation. */
export function buildCheckItems(
  accounts: readonly IdentityClusterAccount[],
  policy: PolicyEvaluationResult | null,
): Pb1CheckItem[] {
  const items: Pb1CheckItem[] = [
    {
      id: 'ask-identity',
      text: 'Hỏi khách 4 số cuối CCCD và số điện thoại đang dùng trên ví.',
      level: 'normal',
    },
  ];

  const hasStrangeDevice = accounts.some((acc) => describeDevice(acc.device_fingerprint).suspicious);
  items.push({
    id: 'confirm-device',
    text: hasStrangeDevice
      ? 'Có dấu hiệu thiết bị lạ: cần xác minh kỹ thiết bị khách đang sử dụng.'
      : 'Xác nhận khách còn dùng thiết bị ghi trên ví.',
    level: hasStrangeDevice ? 'attention' : 'normal',
  });

  accounts.forEach((acc, index) => {
    const tag = `Ví ${String.fromCharCode(65 + (index % 26))}`;
    if (acc.paylater_active_debt_vnd > 0) {
      items.push({
        id: `paylater-${acc.account_id}`,
        text: `${tag} có dư nợ Ví Trả Sau (${formatVnd(acc.paylater_active_debt_vnd)}) cần tất toán trước.`,
        level: 'blocker',
      });
    }
    if (acc.savings_pending_withdrawal_vnd > 0) {
      items.push({
        id: `savings-${acc.account_id}`,
        text: `${tag} đang có lệnh rút Túi Thần Tài chờ xử lý (${formatVnd(acc.savings_pending_withdrawal_vnd)}).`,
        level: 'blocker',
      });
    }
    if (acc.pending_txn_count > 0) {
      items.push({
        id: `pending-txn-${acc.account_id}`,
        text: `${tag} còn ${acc.pending_txn_count} giao dịch đang treo cần kiểm tra.`,
        level: 'attention',
      });
    }
    if (acc.is_recycled_sim) {
      items.push({
        id: `sim-${acc.account_id}`,
        text: `SIM của ${tag} đã bị thu hồi: khách cần số điện thoại mới để gắn vào ví.`,
        level: 'attention',
      });
    }
    if (acc.ato_risk_score > 80) {
      items.push({
        id: `ato-${acc.account_id}`,
        text: `${tag} có nguy cơ chiếm đoạt tài khoản cao (${acc.ato_risk_score}/100): cần chuyển sang chặn lừa đảo.`,
        level: 'blocker',
      });
    }
  });

  if (accounts.length !== 2 && policy && !policy.allowedToExecute) {
    items.push({
      id: 'cluster-size',
      text: `Cụm hiện có ${accounts.length} ví (cần đúng 2 ví nguồn và đích để hợp nhất tự động).`,
      level: 'blocker',
    });
  }

  return items;
}

export interface CustomerGuidance {
  title: string;
  steps: readonly string[];
  securityNote: string;
  fullText: string;
}

/** Step-by-step plain-Vietnamese instructions staff can copy and send to the customer. */
export function buildCustomerGuidance({ ttlMinutes = 30 }: { ttlMinutes?: number } = {}): CustomerGuidance {
  const steps = [
    `Mở liên kết bảo mật MoMo do nhân viên gửi riêng cho bạn (hiệu lực ${ttlMinutes} phút).`,
    'Nhập số điện thoại chính chủ mới muốn sử dụng cho ví.',
    'Nhập mã OTP được gửi qua tin nhắn SMS.',
    'Thực hiện xác thực khuôn mặt theo hướng dẫn trên màn hình.',
    'Hoàn tất: ví sau khi hợp nhất sẽ hoạt động bình thường với số điện thoại mới.',
  ];
  const securityNote = `Lưu ý bảo mật: không chia sẻ mã OTP cho bất kỳ ai, kể cả người tự xưng nhân viên MoMo. Quá ${ttlMinutes} phút chưa hoàn tất, hệ thống sẽ hoàn lại như ban đầu và bạn cần liên hệ lại để được hỗ trợ.`;
  const numbered = steps.map((step, i) => `${i + 1}. ${step}`).join('\n');
  return {
    title: 'Hướng dẫn gửi khách',
    steps,
    securityNote,
    fullText: `${numbered}\n\n${securityNote}`,
  };
}
