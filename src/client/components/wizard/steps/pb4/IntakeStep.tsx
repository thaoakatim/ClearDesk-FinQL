import type { RunDetailResponse } from '@shared/types';
import { Info } from 'lucide-react';
import { RunHeaderCard } from '@client/components/case/RunHeaderCard';
import { EstateIntakePanel } from '@client/components/case/playbooks/EstateSettlementView';
import { useNavigation } from '@client/navigation/navigation-context';
import { useWizardAction, useWizardGuard } from '../../wizard-controls';
import { deriveIntakeState } from './pb4-step-state';

/** PB4 step 1 (Pha 1 · Tiếp nhận & Kiểm kê): death certificate OCR, draining alert, 4 obligation groups, advisory. */
export function IntakeStep({ detail }: { detail: RunDetailResponse }) {
  const { goNext } = useNavigation();
  const state = deriveIntakeState(detail);

  useWizardGuard(state.pendingOcr, 'Kết quả OCR giấy chứng tử chưa được xác nhận');
  useWizardAction({
    label: 'Tiếp tục',
    onClick: goNext,
    disabled: state.disabledReason !== null,
    disabledReason: state.disabledReason ?? undefined,
  });

  return (
    <div className="space-y-3">
      <RunHeaderCard detail={detail} />
      {!state.deathCertConfirmed && !state.pendingOcr && (
        <div
          role="note"
          className="type-caption flex items-start gap-2 rounded-xl border border-info-border bg-info-bg px-3 py-2.5 text-info-text"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            Đọc và xác nhận Giấy chứng tử để ngày mất chính xác trở thành EFFECTIVE_DATE của AUDIT ESTATE_CLAIM. Kịch bản
            mẫu đã có sẵn kết quả kiểm kê, nên bạn vẫn có thể tiếp tục.
          </p>
        </div>
      )}
      {state.pendingOcr && (
        <div
          role="note"
          className="type-caption rounded-xl border border-warning-border bg-warning-bg px-3 py-2.5 text-warning-text"
        >
          Kết quả OCR giấy chứng tử đang chờ xác nhận. Kiểm tra từng trường rồi bấm xác nhận trước khi sang Pha 1.
        </div>
      )}
      <EstateIntakePanel detail={detail} />
    </div>
  );
}
