import type { ReactNode } from 'react';
import type { PlaybookType, RunDetailResponse } from '@shared/types';
import { SkeletonCard } from '@client/components/common/Skeleton';
import { Card } from '@client/components/ui';
import { indexOfStep } from '@client/navigation/playbook-steps';
import { renderPb1Step } from './steps/Pb1Steps';
import { renderPb2Step } from './steps/Pb2Steps';
import { renderPb3Step } from './steps/Pb3Steps';
import { renderPb4Step } from './steps/Pb4Steps';

/**
 * Maps (playbook, step id) to the step body. The only file that knows the four step modules: tasks
 * 6.1 to 6.4 edit their own `steps/PbNSteps.tsx` and never this registry.
 *
 * - `detail === null` (run still loading, or the wizard has no run yet): loading skeleton.
 * - A step id that is not in the playbook's step list: neutral notice, never a crash.
 * - Step modules receive a loaded `RunDetailResponse` and a step id that belongs to their playbook.
 */
export function renderStepBody(playbook: PlaybookType, stepId: string, detail: RunDetailResponse | null): ReactNode {
  if (indexOfStep(playbook, stepId) < 0) {
    return (
      <Card role="status" className="type-body text-ink-muted">
        Bước <span className="font-mono">{stepId}</span> không thuộc quy trình này.
      </Card>
    );
  }
  if (detail === null) {
    return (
      <div role="status" aria-label="Đang tải ticket" className="space-y-3">
        <SkeletonCard lines={4} />
        <SkeletonCard lines={3} />
      </div>
    );
  }
  switch (playbook) {
    case 'PLAYBOOK_1_CONSOLIDATION':
      return renderPb1Step(stepId, detail);
    case 'PLAYBOOK_2_RECONCILE':
      return renderPb2Step(stepId, detail);
    case 'PLAYBOOK_3_SCAM_FREEZE':
      return renderPb3Step(stepId, detail);
    case 'PLAYBOOK_4_ESTATE':
      return renderPb4Step(stepId, detail);
  }
}
