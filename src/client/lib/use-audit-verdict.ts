import { useEffect, useState } from 'react';
import type { AuditVerifyResponse } from '@shared/types';
import { useWorkspace } from '@client/context/workspace-context';
import { apiClient } from './api-client';
import { USE_MOCK } from './env';

/**
 * What the server says about the hash chain of this session (`GET /api/audit/verify`), asked again whenever the log
 * gets a new row. Null until the answer arrives, and for good when the server cannot be asked (demo data, offline):
 * the Audit log then falls back to the local check of the seals.
 */
export function useAuditVerdict(rowCount: number): AuditVerifyResponse | null {
  const { persona } = useWorkspace();
  const [verdict, setVerdict] = useState<AuditVerifyResponse | null>(null);
  useEffect(() => {
    if (USE_MOCK || rowCount === 0) return;
    let cancelled = false;
    apiClient
      .verifyAudit(persona.id)
      .then((response) => {
        if (!cancelled) setVerdict(response);
      })
      .catch((err: unknown) => {
        // Not a reason to bother the person: the local check still shows.
        console.debug('[Audit] Máy chủ chưa xác minh được chuỗi Audit log:', err);
        if (!cancelled) setVerdict(null);
      });
    return () => {
      cancelled = true;
    };
  }, [persona.id, rowCount]);
  return verdict;
}
