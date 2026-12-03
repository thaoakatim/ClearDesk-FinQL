import type { RunDetailResponse } from '@shared/types';
import { Loader2 } from 'lucide-react';
import { StepGrid, StepPane } from '@client/components/layout/StepLayout';
import { ActivityLog } from '@client/components/case/ActivityLog';
import { SagaProgressCard } from '@client/components/case/SagaProgressCard';
import { useNavigation } from '@client/navigation/navigation-context';
import { useWizardAction } from '../../wizard-controls';
import { OutcomeCard } from './OutcomeCard';

/** PB2 step 3 (Thực thi & Nhật ký): 6:4 split with execution steps + outcome on left, audit log on right. */
export function SagaAuditStep({ detail }: { detail: RunDetailResponse }) {
  const { closeWizard } = useNavigation();

  useWizardAction({
    label: 'Hoàn tất & Về Trang chủ',
    onClick: closeWizard,
    disabled: detail.run.status === 'EXECUTING_SAGA',
    disabledReason: 'Hệ thống đang thực thi, chờ hoàn tất trong giây lát',
  });

  return (
    <StepGrid cols="6:4">
      <StepPane>
        {detail.run.status === 'EXECUTING_SAGA' && (
          <div
            role="status"
            className="type-caption flex items-center gap-2 rounded-xl border border-info-border bg-info-bg px-3 py-2 text-info-text"
          >
            <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
            <span>Đang thực thi các bước xử lý… Tiến trình sẽ tự cập nhật.</span>
          </div>
        )}
        <SagaProgressCard steps={detail.sagaSteps} />
        <OutcomeCard detail={detail} />
      </StepPane>

      <StepPane className="pb-12">
        <ActivityLog logs={detail.auditLogs} />
      </StepPane>
    </StepGrid>
  );
}
