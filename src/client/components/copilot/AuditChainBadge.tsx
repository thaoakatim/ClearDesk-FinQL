import { useEffect, useState } from 'react';
import { ShieldAlert, ShieldCheck } from 'lucide-react';
import type { AuditVerifyResponse } from '@shared/types';
import { apiClient } from '@client/lib/api-client';
import { USE_MOCK } from '@client/lib/env';

/**
 * Server-side recomputation of the session's audit hash chain (GET /api/audit/verify), refreshed
 * whenever the run shows a new audit row. Hidden in mock mode and while the first answer is pending.
 */
export function AuditChainBadge({ personaId, auditCount }: { personaId: string; auditCount: number }) {
  const [result, setResult] = useState<AuditVerifyResponse | null>(null);

  useEffect(() => {
    if (USE_MOCK) return;
    let cancelled = false;
    apiClient
      .verifyAudit(personaId)
      .then((body) => {
        if (!cancelled) setResult(body);
      })
      .catch(() => {
        // Display-only check: a failed request leaves the previous result (or nothing) on screen.
      });
    return () => {
      cancelled = true;
    };
  }, [personaId, auditCount]);

  if (!result) return null;
  return result.valid ? (
    <span className="inline-flex items-center gap-1 rounded border border-emerald-700/50 bg-emerald-950/40 px-1.5 py-0.5 text-[10px] text-emerald-300">
      <ShieldCheck className="h-3 w-3" />
      Chuỗi audit hợp lệ ({result.count} dòng)
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded border border-rose-700/60 bg-rose-950/50 px-1.5 py-0.5 text-[10px] text-rose-300">
      <ShieldAlert className="h-3 w-3" />
      Chuỗi audit bị thay đổi
    </span>
  );
}
