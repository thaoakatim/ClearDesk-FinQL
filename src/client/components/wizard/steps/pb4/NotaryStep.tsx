import type { RunDetailResponse } from '@shared/types';
import { CheckCircle2, ShieldAlert } from 'lucide-react';
import { EstateNotaryPanel } from '@client/components/case/playbooks/EstateSettlementView';
import { useNavigation } from '@client/navigation/navigation-context';
import { useWizardAction, useWizardGuard } from '../../wizard-controls';
import { deriveNotaryState, type NotaryState } from './pb4-step-state';

function BlockerBox({ state }: { state: NotaryState }) {
  return (
    <div role="alert" className="space-y-2 rounded-card border border-danger-border bg-danger-bg p-4 text-danger-text">
      <div className="type-card-label flex items-center gap-2">
        <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
        Hard Blocker Pha 2: văn bản công chứng chưa đủ điều kiện pháp lý
      </div>
      <ul className="space-y-1.5">
        {state.blockers.map((blocker) => (
          <li key={`${blocker.code ?? 'blocker'}:${blocker.message}`} className="type-caption space-y-0.5">
            {blocker.code && (
              <code className="rounded border border-danger-border bg-surface px-1.5 py-0.5 font-mono text-[11px] font-semibold">
                {blocker.code}
              </code>
            )}
            <p>{blocker.message}</p>
          </li>
        ))}
      </ul>
      <p className="type-caption">
        Không thể trình Hội sở với văn bản này. Đọc lại một ảnh mẫu hợp lệ (tắt công tắc &quot;&lt; 15 ngày&quot;) hoặc tải ảnh văn bản
        đã sửa lên, rồi xác nhận lại. Lần xác nhận mới nhất sẽ được dùng.
      </p>
    </div>
  );
}

/**
 * PB4 step 3 (Pha 2 · Công chứng & Luật VN): notarized agreement OCR and the legal checks. Moving on needs a confirmed
 * reading whose Phase 2 policy (Điều 59, Điều 650–651, Điều 615) allows execution.
 */
export function NotaryStep({ detail }: { detail: RunDetailResponse }) {
  const { goNext } = useNavigation();
  const state = deriveNotaryState(detail);

  useWizardGuard(state.pendingOcr, 'Kết quả OCR văn bản công chứng chưa được xác nhận');
  useWizardAction({
    label: 'Xác nhận OCR & Tiếp tục',
    onClick: goNext,
    disabled: state.disabledReason !== null,
    disabledReason: state.disabledReason ?? undefined,
  });

  const ready = state.disabledReason === null;

  return (
    <div className="space-y-3">
      {state.blocked && <BlockerBox state={state} />}
      {ready && (
        <div
          role="status"
          className="type-caption flex items-start gap-2 rounded-xl border border-success-border bg-success-bg px-3 py-2.5 text-success-text"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            Văn bản công chứng đã được xác nhận và qua kiểm tra pháp lý. Tiếp tục để HTKH Tier 1 trình Hội sở và Tier 2 ký
            duyệt giải ngân.
          </p>
        </div>
      )}
      <EstateNotaryPanel detail={detail} />
    </div>
  );
}
