import type { ReactNode } from 'react';
import type { RunDetailResponse } from '@shared/types';
import { Card } from '@client/components/ui';
import { BillVisionStep } from './pb2/BillVisionStep';
import { ReconcileApprovalStep } from './pb2/ReconcileApprovalStep';
import { SagaAuditStep } from './pb2/SagaAuditStep';

/**
 * Playbook 2 wizard bodies (3 steps, ids in `navigation/playbook-steps.ts`):
 * `bill-vision` → `reconcile-approval` → `saga-audit`. Each step registers its own primary action and
 * exit guards through `useWizardAction` / `useWizardGuard` from inside its component.
 */
export function renderPb2Step(stepId: string, detail: RunDetailResponse): ReactNode {
  switch (stepId) {
    case 'bill-vision':
      return <BillVisionStep detail={detail} />;
    case 'reconcile-approval':
      return <ReconcileApprovalStep detail={detail} />;
    case 'saga-audit':
      return <SagaAuditStep detail={detail} />;
    default:
      return (
        <Card role="status" className="type-body text-ink-muted">
          Bước <span className="font-mono">{stepId}</span> không thuộc quy trình Đối soát giao dịch.
        </Card>
      );
  }
}
