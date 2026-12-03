import { useCallback, useRef, useState } from 'react';
import type { ApproveRunResponse } from '@shared/types';
import { useWorkspace } from '@client/context/workspace-context';
import { isTransportError, notifyApiError, toApiError, type ApiError } from '@client/lib/api-error';
import type { ApprovalDecision } from '@client/lib/run-rules';

export interface DecisionResult {
  decision: ApprovalDecision;
  response: ApproveRunResponse;
}

export interface DecisionController {
  /** Decision being sent right now, or null. */
  sending: ApprovalDecision | null;
  error: ApiError | null;
  /** Last accepted decision of this step. */
  result: DecisionResult | null;
  /** Sends one decision. Ignores the call while another one is in flight. Resolves true when accepted. */
  submit: (decision: ApprovalDecision) => Promise<boolean>;
}

/**
 * One approve request at a time for a wizard step. The workspace builds the idempotency key
 * (`approve:<run>:<decision>`), so a retry or double click replays the first decision.
 * Errors stay in `error` for an `ErrorNotice`; transport errors are also toasted.
 */
export function useDecision(runId: string): DecisionController {
  const { submitDecision } = useWorkspace();
  const [sending, setSending] = useState<ApprovalDecision | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [result, setResult] = useState<DecisionResult | null>(null);
  const inFlightRef = useRef(false);

  const submit = useCallback(
    async (decision: ApprovalDecision): Promise<boolean> => {
      if (inFlightRef.current) return false;
      inFlightRef.current = true;
      setSending(decision);
      setError(null);
      setResult(null);
      try {
        const response = await submitDecision(runId, decision);
        setResult({ decision, response });
        return true;
      } catch (err) {
        const apiErr = toApiError(err);
        setError(apiErr);
        if (isTransportError(apiErr)) notifyApiError(apiErr, 'Không gửi được quyết định');
        return false;
      } finally {
        inFlightRef.current = false;
        setSending(null);
      }
    },
    [runId, submitDecision],
  );

  return { sending, error, result, submit };
}
