import type { ReactNode } from 'react';
import type { RunDetailResponse } from '@shared/types';
import { Card } from '@client/components/ui';
import { CaseSummaryStep } from './pb1/CaseSummaryStep';
import { FinalResultStep } from './pb1/FinalResultStep';
import { PolicyApprovalStep } from './pb1/PolicyApprovalStep';
import { SagaHandoffStep } from './pb1/SagaHandoffStep';

/**
 * Playbook 1 (Hợp nhất ví + Bàn giao khách hàng) step bodies, one component per step so each owns its hooks:
 * `case-summary`, `policy-approval`, `saga-handoff`, `final-result` (ids from `navigation/playbook-steps.ts`).
 * The registry calls this with a loaded run.
 */
export function renderPb1Step(stepId: string, detail: RunDetailResponse): ReactNode {
  switch (stepId) {
    case 'case-summary':
      return <CaseSummaryStep detail={detail} />;
    case 'policy-approval':
      return <PolicyApprovalStep detail={detail} />;
    case 'saga-handoff':
      return <SagaHandoffStep detail={detail} />;
    case 'final-result':
      return <FinalResultStep detail={detail} />;
    default:
      return (
        <Card role="status" className="type-body text-ink-muted">
          Bước <span className="font-mono">{stepId}</span> không thuộc quy trình Hợp nhất ví.
        </Card>
      );
  }
}
