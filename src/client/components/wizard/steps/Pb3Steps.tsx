import type { ReactNode } from 'react';
import type { RunDetailResponse } from '@shared/types';
import { Card } from '@client/components/ui';
import { FreezeScopeStep } from './pb3/FreezeScopeStep';
import { IntakeStep } from './pb3/IntakeStep';
import { MoneyTrailStep } from './pb3/MoneyTrailStep';
import { SagaIncidentStep } from './pb3/SagaIncidentStep';

/**
 * Playbook 3 ("Chặn tiền lừa đảo") step bodies.
 */
export function renderPb3Step(stepId: string, detail: RunDetailResponse | null): ReactNode {
  if (stepId === 'scam-intake') {
    return <IntakeStep detail={detail} />;
  }
  if (detail === null) {
    return (
      <Card role="status" className="type-body text-ink-muted">
        Chưa có hồ sơ để hiển thị bước này. Hãy quay lại bước Tiếp nhận báo lừa đảo.
      </Card>
    );
  }
  switch (stepId) {
    case 'money-trail':
      return <MoneyTrailStep detail={detail} />;
    case 'freeze-scope':
      return <FreezeScopeStep detail={detail} />;
    case 'saga-incident':
      return <SagaIncidentStep detail={detail} />;
    default:
      return (
        <Card role="status" className="type-body text-ink-muted">
          Bước <span className="font-mono">{stepId}</span> không thuộc quy trình này.
        </Card>
      );
  }
}
