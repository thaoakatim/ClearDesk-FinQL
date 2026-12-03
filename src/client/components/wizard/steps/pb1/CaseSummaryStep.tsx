import type { RunDetailResponse } from '@shared/types';
import { DecisionBriefCard } from '@client/components/case/DecisionBriefCard';
import { WalletComparePanel } from '@client/components/case/playbooks/ConsolidationView';
import { RunHeaderCard } from '@client/components/case/RunHeaderCard';
import { useNavigation } from '@client/navigation/navigation-context';
import { useWizardAction } from '@client/components/wizard/wizard-controls';
import { clusterAccountCount, CONTINUE_LABEL } from './pb1-rules';
import { StepNotice } from './StepNotice';

/** PB1 step 1: ticket header, Decision Brief and the Ví A ↔ Ví B comparison. Always allows advancing. */
export function CaseSummaryStep({ detail }: { detail: RunDetailResponse }) {
  const { goNext } = useNavigation();
  useWizardAction({ label: CONTINUE_LABEL, onClick: goNext });

  const policy = detail.policyEvaluation;
  const accountCount = clusterAccountCount(detail);
  const blocked = policy !== null && !policy.allowedToExecute;

  return (
    <div className="space-y-3">
      <RunHeaderCard detail={detail} />

      {accountCount === null && (
        <StepNotice tone="info" busy title="Đang truy vấn cụm danh tính">
          Worker đang chạy FIND IDENTITY_CLUSTER. Ví và Độ khớp sẽ tự hiện khi có kết quả.
        </StepNotice>
      )}

      {accountCount !== null && accountCount !== 2 && (
        <StepNotice tone="warning" title={`Cụm danh tính có ${accountCount} ví, không phải 2 ví`}>
          Playbook 1 chỉ hợp nhất tự động khi có đúng một ví nguồn và một ví đích cùng chủ. Hệ thống không đoán ví nguồn
          hay ví đích khi cụm không rõ ràng, nên Policy Engine có thể chặn hồ sơ này. Bạn vẫn có thể bấm Tiếp tục để đọc
          lý do ở bước sau.
        </StepNotice>
      )}

      {blocked && (
        <StepNotice tone="danger" title="Policy-as-Code đang chặn thực thi hồ sơ này">
          {policy.blockers.length > 0 ? policy.blockers.join(' ') : policy.recommendedAction}
          {(policy.errorCodes?.length ?? 0) > 0 && (
            <span className="mt-1 flex flex-wrap gap-1">
              {policy.errorCodes?.map((code) => (
                <code key={code} className="rounded border border-danger-border bg-surface px-1.5 py-0.5 font-mono text-[11px]">
                  {code}
                </code>
              ))}
            </span>
          )}
          <span className="mt-1 block">Bạn vẫn có thể bấm Tiếp tục để xem chi tiết các điều kiện chặn.</span>
        </StepNotice>
      )}

      <DecisionBriefCard ticket={detail.ticket} />
      <WalletComparePanel detail={detail} />
    </div>
  );
}
