import type { EstatePolicyCode, PolicyEvaluationResult } from '@shared/types';
import { CheckCircle2, Clock, Gavel, TriangleAlert, XCircle } from 'lucide-react';
import { Card, Pill, type PillTone } from '@client/components/ui';
import { cx } from '@client/lib/cx';
import { formatVnd } from '@client/lib/format';

export type LegalRowStatus = 'pass' | 'blocked' | 'warning' | 'pending';

export interface LegalRow {
  id: 'ARTICLE_59' | 'ARTICLE_650_651' | 'ARTICLE_615' | 'GROUP_4_HOLD';
  article: string;
  requirement: string;
  status: LegalRowStatus;
  /** Policy code behind a blocked or warning row. */
  code: EstatePolicyCode | null;
  detail: string;
}

const PENDING_NOTARIZED = 'Chờ xác nhận OCR Văn bản công chứng (Pha 2) để kiểm tra điều kiện này.';

/** Blocker text of `code` (blockers and errorCodes are index-aligned), or null when the code is absent. */
function blockerFor(policy: PolicyEvaluationResult, code: EstatePolicyCode): string | null {
  const index = policy.errorCodes?.indexOf(code) ?? -1;
  if (index < 0) return null;
  return policy.blockers[index] ?? policy.blockers.find((b) => b.startsWith(code)) ?? code;
}

function ruleStartingWith(policy: PolicyEvaluationResult, prefix: string): string | null {
  return policy.deterministicRules.find((r) => r.startsWith(prefix)) ?? null;
}

/**
 * The four Phase 2 legal checks as pass / blocked / warning / pending rows, derived from the policy result
 * (`errorCodes`, `blockers`, `warnings`, `deterministicRules`, `estateSettlement`). Before the notarized
 * agreement is confirmed (`phase2` false) the document-based checks stay pending.
 */
export function deriveLegalRows(policy: PolicyEvaluationResult | null, phase2: boolean): LegalRow[] {
  const plan = policy?.estateSettlement ?? null;

  const documentRow = (
    id: 'ARTICLE_59' | 'ARTICLE_650_651',
    article: string,
    requirement: string,
    code: EstatePolicyCode,
    rulePrefix: string,
  ): LegalRow => {
    const blocker = policy ? blockerFor(policy, code) : null;
    if (blocker) return { id, article, requirement, status: 'blocked', code, detail: blocker };
    const rule = phase2 && policy ? ruleStartingWith(policy, rulePrefix) : null;
    if (rule) return { id, article, requirement, status: 'pass', code: null, detail: rule };
    return { id, article, requirement, status: 'pending', code: null, detail: PENDING_NOTARIZED };
  };

  const rows: LegalRow[] = [
    documentRow(
      'ARTICLE_59',
      'Điều 59 Luật Công chứng 2024',
      'Niêm yết văn bản phân chia di sản ≥ 15 ngày trước ngày công chứng',
      'ERR_LEGAL_NOTICE_UNDER_15D',
      'Điều 59',
    ),
    documentRow(
      'ARTICLE_650_651',
      'Điều 650–651 BLDS 2015',
      'Tổng tỷ lệ hưởng của những người thừa kế = 100%',
      'ERR_LEGAL_SHARE_MISMATCH',
      'Điều 650–651',
    ),
  ];

  if (plan) {
    const maths = `CAP_DEBT_TO_ESTATE: khấu trừ min(nợ có ủy quyền ${formatVnd(plan.authorizedPartnerLoansVnd)}, tổng di sản ${formatVnd(plan.totalEstateAssetsVnd)}) = ${formatVnd(plan.deductedDebtVnd)}${phase2 ? '' : ' (dự kiến)'}.`;
    rows.push({
      id: 'ARTICLE_615',
      article: 'Điều 615 BLDS 2015',
      requirement: 'Trần nợ = tổng di sản (CAP_DEBT_TO_ESTATE), người thừa kế không phải gánh phần nợ vượt di sản',
      status: plan.capApplied ? 'warning' : 'pass',
      code: null,
      detail: plan.capApplied
        ? `${maths} Nợ vượt di sản nên đã áp trần; phần vượt không truy thu từ người thừa kế.`
        : maths,
    });
  } else {
    rows.push({
      id: 'ARTICLE_615',
      article: 'Điều 615 BLDS 2015',
      requirement: 'Trần nợ = tổng di sản (CAP_DEBT_TO_ESTATE), người thừa kế không phải gánh phần nợ vượt di sản',
      status: 'pending',
      code: null,
      detail: 'Chưa có số liệu di sản từ AUDIT ESTATE_CLAIM.',
    });
  }

  const disputeWarning = policy?.warnings?.find((w) => w.code === 'ERR_PENDING_DISPUTE_HOLD') ?? null;
  const group4Requirement = 'Nhóm 4 (giao dịch treo, phí tranh chấp): chỉ giữ riêng phần tranh chấp (hold_vnd), vẫn chi trả phần còn lại';
  if (disputeWarning || (plan && plan.holdVnd > 0)) {
    rows.push({
      id: 'GROUP_4_HOLD',
      article: 'Nhóm 4 · Giữ một phần',
      requirement: group4Requirement,
      status: 'warning',
      code: 'ERR_PENDING_DISPUTE_HOLD',
      detail:
        disputeWarning?.message ??
        `ERR_PENDING_DISPUTE_HOLD: giữ ${formatVnd(plan?.holdVnd ?? 0)} trong hold_vnd, không chặn chi trả phần không tranh chấp.`,
    });
  } else if (plan) {
    rows.push({
      id: 'GROUP_4_HOLD',
      article: 'Nhóm 4 · Giữ một phần',
      requirement: group4Requirement,
      status: 'pass',
      code: null,
      detail: 'Không còn khoản tranh chấp mở: hold_vnd = 0đ, chi trả toàn bộ phần di sản ròng.',
    });
  } else {
    rows.push({
      id: 'GROUP_4_HOLD',
      article: 'Nhóm 4 · Giữ một phần',
      requirement: group4Requirement,
      status: 'pending',
      code: null,
      detail: 'Chưa có số liệu di sản từ AUDIT ESTATE_CLAIM.',
    });
  }
  return rows;
}

const ROW_STYLE: Record<
  LegalRowStatus,
  { label: string; tone: PillTone; box: string; icon: typeof CheckCircle2; iconClass: string }
> = {
  pass: {
    label: 'Đạt',
    tone: 'success',
    box: 'border-success-border bg-success-bg',
    icon: CheckCircle2,
    iconClass: 'text-success-solid',
  },
  blocked: {
    label: 'Bị chặn',
    tone: 'danger',
    box: 'border-danger-border bg-danger-bg',
    icon: XCircle,
    iconClass: 'text-danger-solid',
  },
  warning: {
    label: 'Cảnh báo',
    tone: 'warning',
    box: 'border-warning-border bg-warning-bg',
    icon: TriangleAlert,
    iconClass: 'text-warning-solid',
  },
  pending: { label: 'Chờ kiểm tra', tone: 'neutral', box: 'border-line bg-subtle', icon: Clock, iconClass: 'text-ink-disabled' },
};

/**
 * Phase 2 legal compliance card (Điều 59, Điều 650–651, Điều 615, Nhóm 4 partial hold), one row per rule
 * with its status and policy code. Static card, never lifts.
 */
export function EstateLegalPolicyCard({ policy, phase2 }: { policy: PolicyEvaluationResult | null; phase2: boolean }) {
  const rows = deriveLegalRows(policy, phase2);
  const blocked = rows.some((r) => r.status === 'blocked');
  const pending = rows.some((r) => r.status === 'pending');

  const summary: { label: string; tone: PillTone } = blocked
    ? { label: 'Bị chặn bởi Policy', tone: 'danger' }
    : !phase2
      ? { label: 'Chờ OCR văn bản công chứng', tone: 'neutral' }
      : pending
        ? { label: 'Chưa đủ dữ liệu', tone: 'neutral' }
        : rows.some((r) => r.status === 'warning')
          ? { label: 'Đạt, có cảnh báo', tone: 'warning' }
          : { label: 'Đạt toàn bộ', tone: 'success' };

  return (
    <Card className="space-y-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="type-card-label flex items-center gap-2 text-ink">
          <Gavel className="h-4 w-4 text-momo-pink-plus2" aria-hidden="true" />
          Kiểm chứng pháp lý Pha 2 (Luật VN)
        </div>
        <Pill tone={summary.tone}>{summary.label}</Pill>
      </div>

      <ul className="space-y-2">
        {rows.map((row) => {
          const style = ROW_STYLE[row.status];
          const Icon = style.icon;
          return (
            <li key={row.id} className={cx('space-y-1 rounded-xl border px-3 py-2.5', style.box)}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex min-w-0 items-start gap-2">
                  <Icon className={cx('mt-0.5 h-4 w-4 shrink-0', style.iconClass)} aria-hidden="true" />
                  <div className="min-w-0">
                    <div className="font-semibold text-ink">{row.article}</div>
                    <div className="type-caption text-ink-secondary">{row.requirement}</div>
                  </div>
                </div>
                <Pill tone={style.tone}>{style.label}</Pill>
              </div>
              {row.code && (
                <code className="inline-block rounded bg-surface px-1.5 py-0.5 font-mono text-[11px] font-semibold text-ink-secondary">
                  {row.code}
                </code>
              )}
              <p className="type-caption break-words text-ink-secondary">{row.detail}</p>
            </li>
          );
        })}
      </ul>

      {policy && (
        <div className="type-caption text-ink-muted">
          <span className="font-semibold text-ink">Khuyến nghị: </span>
          {policy.recommendedAction}
        </div>
      )}
    </Card>
  );
}
