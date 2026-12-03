import type { IdentityClusterAccount, RunDetailResponse } from '@shared/types';
import { AlertTriangle, CheckCircle2, ClipboardCheck, PhoneCall, XCircle } from 'lucide-react';
import { DecisionBriefCard } from '@client/components/case/DecisionBriefCard';
import { identityCluster, WalletComparePanel } from '@client/components/case/playbooks/ConsolidationView';
import { CopyButton } from '@client/components/common/CopyButton';
import { StepGrid, StepPane } from '@client/components/layout/StepLayout';
import { Card } from '@client/components/ui';
import { useWizardAction } from '@client/components/wizard/wizard-controls';
import { TICKET_SUMMARY_LABEL } from '@client/lib/copy/terms';
import { cx } from '@client/lib/cx';
import { useNavigation } from '@client/navigation/navigation-context';
import { clusterAccountCount, CONTINUE_LABEL } from './pb1-rules';
import { buildCheckItems, type CheckItemLevel } from './pb1-summary';
import { StepNotice } from './StepNotice';

const LEVEL_STYLE: Record<CheckItemLevel, { icon: typeof CheckCircle2; iconClass: string; textClass: string }> = {
  normal: { icon: CheckCircle2, iconClass: 'text-success-solid', textClass: 'text-ink-secondary' },
  attention: { icon: AlertTriangle, iconClass: 'text-warning-solid', textClass: 'text-warning-text' },
  blocker: { icon: XCircle, iconClass: 'text-danger-solid', textClass: 'text-danger-text font-medium' },
};

function clusterAccounts(detail: RunDetailResponse): readonly IdentityClusterAccount[] {
  return identityCluster(detail)?.accounts ?? [];
}

/**
 * PB1 Step 1 ("Thông tin ticket"): 6:4 split fitting one desktop viewport (`desk:` panes scroll independently).
 * Left: compact cluster notice (when loading/odd count/blocked), horizontal Match score card, and 2-col wallet cards.
 * Right: compact Ticket summary, data-driven checklist ("Việc cần kiểm tra"), and masked customer contact card.
 */
export function CaseSummaryStep({ detail }: { detail: RunDetailResponse }) {
  const { goNext } = useNavigation();
  useWizardAction({ label: CONTINUE_LABEL, onClick: goNext });

  const policy = detail.policyEvaluation;
  const accountCount = clusterAccountCount(detail);
  const accounts = clusterAccounts(detail);
  const blocked = policy !== null && !policy.allowedToExecute;
  const checkItems = buildCheckItems(accounts, policy);

  const brief = detail.ticket.decision_brief_json;
  const customerDraft =
    brief?.reassurance?.text ??
    brief?.customerDraftMessage ??
    'MoMo đã tiếp nhận yêu cầu hợp nhất ví của bạn. Sau khi nhân viên kiểm tra thông tin, bạn sẽ nhận được liên kết bảo mật để tự xác thực số điện thoại mới.';
  const maskedPhones = [...new Set(accounts.map((a) => a.phone).filter(Boolean))];

  return (
    <StepGrid cols="6:4">
      <StepPane as="section" aria-label="Thông tin đối chiếu các ví">
        {accountCount === null && (
          <StepNotice tone="info" busy>
            Đang tra cứu các ví liên quan. Độ khớp và thông tin ví sẽ tự hiện khi hoàn tất.
          </StepNotice>
        )}

        {accountCount !== null && accountCount !== 2 && (
          <StepNotice tone="warning">
            Cụm hiện có {accountCount} ví (cần đúng 2 ví nguồn và đích để hợp nhất tự động). Bấm Tiếp tục để xem chi tiết điều kiện.
          </StepNotice>
        )}

        {blocked && (
          <StepNotice tone="danger">
            {policy.blockers[0] ?? policy.recommendedAction} Bạn vẫn có thể bấm Tiếp tục để xem chi tiết ở bước sau.
          </StepNotice>
        )}

        <WalletComparePanel detail={detail} />
      </StepPane>

      <StepPane as="aside" aria-label="Tóm tắt và việc cần kiểm tra" className="pb-12">
        <DecisionBriefCard
          ticket={detail.ticket}
          compact
          hideRecommendation
          title={TICKET_SUMMARY_LABEL}
          ticketDescription={detail.ticket.description}
        />

        <Card as="section" padding="sm" aria-label="Việc cần kiểm tra" className="type-caption space-y-2">
          <div className="type-card-label flex items-center gap-1.5 text-ink">
            <ClipboardCheck className="h-4 w-4 text-momo-pink-plus2" aria-hidden="true" />
            Việc cần kiểm tra
          </div>
          <ul className="space-y-1.5">
            {checkItems.map((item) => {
              const style = LEVEL_STYLE[item.level];
              const Icon = style.icon;
              return (
                <li key={item.id} className="flex items-start gap-2">
                  <Icon aria-hidden="true" className={cx('mt-0.5 size-3.5 shrink-0', style.iconClass)} />
                  <span className={cx('min-w-0 break-words', style.textClass)}>{item.text}</span>
                </li>
              );
            })}
          </ul>
        </Card>

        <Card as="section" padding="sm" aria-label="Liên hệ khách" className="type-caption space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="type-card-label flex items-center gap-1.5 text-ink">
              <PhoneCall className="h-4 w-4 text-momo-pink-plus2" aria-hidden="true" />
              Liên hệ khách
            </div>
            <CopyButton text={customerDraft} label="Sao chép tin nhắn" className="px-2 py-0.5 text-[11px]" />
          </div>

          <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-xl border border-line bg-subtle px-3 py-1.5">
            <span className="text-ink-muted">SĐT trên hồ sơ</span>
            <span className="font-mono font-semibold text-ink">
              {maskedPhones.length > 0 ? maskedPhones.join(' · ') : 'Đang cập nhật'}
            </span>
          </div>

          <div className="rounded-xl border border-line bg-subtle px-3 py-2 text-ink-secondary">
            <div className="mb-1 text-[11px] font-semibold text-ink-muted">Tin nhắn gợi ý gửi khách</div>
            <p className="whitespace-pre-wrap break-words text-ink">{customerDraft}</p>
          </div>

          <p className="text-[11px] text-ink-muted">Chỉ gửi qua kênh MoMo chính thức.</p>
        </Card>
      </StepPane>
    </StepGrid>
  );
}
