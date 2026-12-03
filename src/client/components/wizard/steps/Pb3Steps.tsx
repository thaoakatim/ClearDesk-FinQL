import type { ReactNode } from 'react';
import type { RunDetailResponse } from '@shared/types';
import { Card } from '@client/components/ui';
import { FreezeScopeStep } from './pb3/FreezeScopeStep';
import { MoneyTrailStep } from './pb3/MoneyTrailStep';
import { SagaIncidentStep } from './pb3/SagaIncidentStep';

/**
 * Playbook 3 (Truy vết & Phong tỏa khẩn cấp) step bodies. Each step is its own component so its
 * wizard hooks (action, guard) live and die with the step the registry shows.
 */
export function renderPb3Step(stepId: string, detail: RunDetailResponse): ReactNode {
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
          Bước <span className="font-mono">{stepId}</span> không thuộc Playbook 3.
        </Card>
      );
  }
}
