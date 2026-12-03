import type { PolicyEvaluationResult } from '@shared/types';
import { CheckCircle2, ShieldCheck, TriangleAlert, XCircle, type LucideIcon } from 'lucide-react';
import { Card, Pill } from '@client/components/ui';
import { cx } from '@client/lib/cx';
import {
  buildPolicyCheckItems,
  policyRiskScoreLabel,
  policyVerdictLabel,
  type PolicyCheckKind,
} from './policy-check-items';

const ITEM_STYLE: Record<PolicyCheckKind, { icon: LucideIcon; iconClass: string; textClass: string; label: string }> = {
  fail: { icon: XCircle, iconClass: 'text-danger-solid', textClass: 'text-danger-text', label: 'Chưa đạt' },
  warn: { icon: TriangleAlert, iconClass: 'text-warning-solid', textClass: 'text-warning-text', label: 'Lưu ý' },
  pass: { icon: CheckCircle2, iconClass: 'text-success-solid', textClass: 'text-ink-secondary', label: 'Đạt' },
};

export interface PolicyCardProps {
  policy: PolicyEvaluationResult;
  compact?: boolean;
  hideRecommendation?: boolean;
}

/**
 * "Kết quả kiểm tra điều kiện": one row per check with a green tick (passed), a red cross (not met) or an amber
 * triangle (note), then the recommendation. The sentences are plain Vietnamese from the server; a machine code, if
 * there is one, sits small and grey after its sentence so a person can quote it when reporting a problem.
 */
export function PolicyCard({ policy, compact = false, hideRecommendation = false }: PolicyCardProps) {
  const items = buildPolicyCheckItems(policy);
  const riskScore = policyRiskScoreLabel(policy);

  return (
    <Card
      as="section"
      padding={compact ? 'sm' : 'md'}
      className={cx('type-caption', compact ? 'space-y-2' : 'space-y-2.5')}
      aria-label="Kết quả kiểm tra điều kiện"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="type-card-label flex items-center gap-1.5 text-ink">
          <ShieldCheck className="h-4 w-4 text-momo-pink-plus2" aria-hidden="true" />
          Kết quả kiểm tra điều kiện
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {riskScore && (
            <Pill tone="warning" className="num-tabular">
              {riskScore}
            </Pill>
          )}
          <Pill tone={policy.allowedToExecute ? 'success' : 'danger'}>{policyVerdictLabel(policy)}</Pill>
        </div>
      </div>

      {items.length > 0 && (
        <ul className={compact ? 'space-y-1' : 'space-y-1.5'}>
          {items.map((item, index) => {
            const style = ITEM_STYLE[item.kind];
            const Icon = style.icon;
            return (
              <li key={`${index}:${item.kind}:${item.text}`} className="flex items-start gap-2">
                <Icon className={cx('mt-0.5 h-3.5 w-3.5 shrink-0', style.iconClass)} aria-hidden="true" />
                <span className="sr-only">{style.label}: </span>
                <span className={cx('min-w-0 break-words', style.textClass)}>
                  {item.text}
                  {item.code && <code className="ml-1.5 font-mono text-[11px] font-normal text-ink-muted">{item.code}</code>}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {!hideRecommendation && (
        <div className="text-ink-secondary">
          <span className="font-semibold text-ink">Khuyến nghị: </span>
          {policy.recommendedAction}
        </div>
      )}
    </Card>
  );
}
