import type { PlaybookType, RunDetailResponse, RunStatus } from '@shared/types';
// Relative imports on purpose: this module is pure and also type-checked by the server/test project,
// whose path map has no `@client/*`.
import { findApproval, isEstatePhase2, visionResultsFor } from '../lib/run-rules';
import { clampStepIndex } from './playbook-steps';

/**
 * Maps the state of a run to the wizard step the user should land on when opening a ticket, a run
 * or a playbook ("open at the exact current step", docs/ui-design-system.md §3.5).
 *
 * Step indexes (see playbook-steps.ts):
 *   PB1: 0 case summary, 1 policy + approval, 2 Saga + handoff, 3 final result
 *   PB2: 0 bill OCR, 1 reconciliation + approval, 2 Saga + audit
 *   PB3: 0 money trail, 1 freeze scope + confirmation, 2 Saga + incident trace
 *   PB4: 0 intake, 1 Phase 1 hold, 2 notarized agreement, 3 approval flow + settlement
 *
 * A run that nobody has acted on yet lands on step 0, so the reviewer reads the case before deciding.
 */

const EXECUTION_STATUSES: ReadonlySet<RunStatus> = new Set<RunStatus>([
  'EXECUTING_SAGA',
  'WAITING_CUSTOMER',
  'COMPLETED',
  'ROLLED_BACK',
]);

/** Something was decided on a PB1 to PB3 run: an approval, a Saga, a handoff, or an execution status. */
function hasExecutionStarted(detail: RunDetailResponse): boolean {
  return (
    findApproval(detail, 'APPROVED') !== null ||
    detail.sagaSteps.length > 0 ||
    detail.customerHandoff !== null ||
    EXECUTION_STATUSES.has(detail.run.status)
  );
}

/** A decision was taken that keeps the user on the approval step: reject, escalate, or a policy block. */
function isDecisionPending(detail: RunDetailResponse): boolean {
  return (
    detail.run.status === 'BLOCKED_POLICY' ||
    detail.run.status === 'ESCALATED_SCAM' ||
    findApproval(detail, 'REJECTED') !== null ||
    findApproval(detail, 'ESCALATE_TO_RISK') !== null
  );
}

function deriveConsolidation(detail: RunDetailResponse): number {
  if (detail.run.status === 'COMPLETED') return 3;
  if (hasExecutionStarted(detail)) return 2;
  if (isDecisionPending(detail)) return 1;
  return 0;
}

function deriveReconcile(detail: RunDetailResponse): number {
  if (hasExecutionStarted(detail)) return 2;
  const billConfirmed = visionResultsFor(detail, 'PB2_BILL').some((v) => v.status === 'CONFIRMED');
  if (billConfirmed || isDecisionPending(detail)) return 1;
  return 0;
}

function deriveScamFreeze(detail: RunDetailResponse): number {
  if (hasExecutionStarted(detail)) return 3;
  if (isDecisionPending(detail)) return 2;
  if (detail.auditLogs.some((a) => a.action === 'TRACE_TARGET_CONFIRMED')) return 1;
  return 0;
}

/** Phase 2 settled: the audit trail or the last Saga step records `CLOSED_ESTATE_SETTLED`. */
function isEstateSettled(detail: RunDetailResponse): boolean {
  return (
    detail.auditLogs.some((a) => a.action === 'ESTATE_SETTLED') ||
    detail.sagaSteps.some((s) => s.status === 'SUCCEEDED' && s.result_json?.accountStatus === 'CLOSED_ESTATE_SETTLED')
  );
}

/** Phase 1 finished: the hold Saga completed and the official documents left the Outbox. */
function isEstatePhase1Done(detail: RunDetailResponse): boolean {
  return (
    detail.auditLogs.some((a) => a.action === 'ESTATE_PHASE1_COMPLETED') ||
    detail.sagaSteps.some((s) => s.action_name === 'RELEASE_ESTATE_OUTBOX' && s.status === 'SUCCEEDED') ||
    (detail.outbox ?? []).some(
      (o) => o.status === 'RELEASED' && (o.kind === 'BALANCE_CONFIRMATION' || o.kind === 'FAMILY_NOTICE'),
    )
  );
}

function deriveEstate(detail: RunDetailResponse): number {
  if (isEstateSettled(detail)) return 3;

  // Phase 2 is on this same run once a notarized agreement is CONFIRMED.
  if (isEstatePhase2(detail)) {
    const submitted = findApproval(detail, 'SUBMIT_TO_HQ_LEGAL') !== null;
    return submitted || detail.run.status === 'EXECUTING_SAGA' ? 3 : 2;
  }

  if (isEstatePhase1Done(detail)) return 2;

  const phase1Started =
    findApproval(detail, 'APPROVED') !== null ||
    detail.sagaSteps.length > 0 ||
    detail.run.status === 'EXECUTING_SAGA' ||
    detail.run.status === 'ROLLED_BACK';
  if (phase1Started) return 1;

  const deathCertConfirmed = visionResultsFor(detail, 'PB4_DEATH_CERT').some((v) => v.status === 'CONFIRMED');
  return deathCertConfirmed ? 1 : 0;
}

/**
 * Step index to open the wizard on. `detail` null (not loaded yet) returns 0. The result is always a
 * valid index of the playbook's step list.
 */
export function deriveInitialStep(playbook: PlaybookType, detail: RunDetailResponse | null): number {
  if (!detail) return 0;
  let raw: number;
  switch (playbook) {
    case 'PLAYBOOK_1_CONSOLIDATION':
      raw = deriveConsolidation(detail);
      break;
    case 'PLAYBOOK_2_RECONCILE':
      raw = deriveReconcile(detail);
      break;
    case 'PLAYBOOK_3_SCAM_FREEZE':
      raw = deriveScamFreeze(detail);
      break;
    case 'PLAYBOOK_4_ESTATE':
      raw = deriveEstate(detail);
      break;
  }
  return clampStepIndex(playbook, raw);
}
