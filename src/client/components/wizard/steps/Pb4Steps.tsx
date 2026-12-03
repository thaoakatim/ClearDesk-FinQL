import type { ReactNode } from 'react';
import type { RunDetailResponse } from '@shared/types';
import { Card } from '@client/components/ui';
import { HoldStep } from './pb4/HoldStep';
import { IntakeStep } from './pb4/IntakeStep';
import { NotaryStep } from './pb4/NotaryStep';
import { SettleStep } from './pb4/SettleStep';

/**
 * Playbook 4 (Thừa kế Tài sản Ví) wizard bodies. Both legal phases run on the SAME run: steps 1-2 are Phase 1
 * (reversible hold), steps 3-4 are Phase 2 (opens once a PB4_NOTARIZED OCR result is CONFIRMED). No step calls an
 * endpoint that does not exist; moving between phases is local navigation. Each step registers its own primary
 * action and guards through `useWizardAction` / `useWizardGuard`; `key` resets step state when the run changes.
 */
export function renderPb4Step(stepId: string, detail: RunDetailResponse): ReactNode {
  const key = detail.run.run_id;
  switch (stepId) {
    case 'estate-intake':
      return <IntakeStep key={key} detail={detail} />;
    case 'estate-hold':
      return <HoldStep key={key} detail={detail} />;
    case 'estate-notary':
      return <NotaryStep key={key} detail={detail} />;
    case 'estate-settle':
      return <SettleStep key={key} detail={detail} />;
    default:
      return (
        <Card role="status" className="type-body text-ink-muted">
          Bước <span className="font-mono">{stepId}</span> không thuộc quy trình Thừa kế tài sản ví.
        </Card>
      );
  }
}
