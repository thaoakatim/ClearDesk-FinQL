import { useState } from 'react';
import type { RunDetailResponse } from '@shared/types';
import { CheckCircle2, Info, ShieldAlert } from 'lucide-react';
import { EstateLegalPolicyCard } from '@client/components/case/estate/EstateLegalPolicyCard';
import { NotarySamplePicker } from '@client/components/case/estate/NotarySamplePicker';
import { VisionOcrPanel } from '@client/components/case/ocr/VisionOcrPanel';
import { StepGrid, StepPane } from '@client/components/layout/StepLayout';
import { useWorkspace } from '@client/context/workspace-context';
import { notifyApiError, toApiError } from '@client/lib/api-error';
import { estatePhase2Child, isEstatePhase2, permissionLock } from '@client/lib/run-rules';
import { useNavigation } from '@client/navigation/navigation-context';
import { useWizardAction, useWizardGuard } from '../../wizard-controls';
import {
  deriveNotaryState,
  GO_PHASE2_CHILD_LABEL,
  isCompletedPhase1Root,
  OPEN_PHASE2_LABEL,
  type NotaryState,
} from './pb4-step-state';

function BlockerBox({ state }: { state: NotaryState }) {
  return (
    <div role="alert" className="space-y-2 rounded-card border border-danger-border bg-danger-bg p-4 text-danger-text">
      <div className="type-card-label flex items-center gap-2">
        <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
        Chưa đủ điều kiện pháp lý để chi trả thừa kế
      </div>
      <ul className="space-y-1.5">
        {state.blockers.map((blocker) => (
          <li key={`${blocker.code ?? 'blocker'}:${blocker.message}`} className="type-caption">
            {blocker.message}
          </li>
        ))}
      </ul>
      <p className="type-caption">
        Không thể trình Hội sở với văn bản này. Hãy tắt công tắc &quot;&lt; 15 ngày&quot; để chọn mẫu hợp lệ hoặc tải ảnh
        văn bản đã sửa lên rồi xác nhận lại.
      </p>
    </div>
  );
}

/**
 * PB4 step 3 ("Thẩm định văn bản thừa kế"): 6:4 split fitting one desktop viewport.
 * Left: notarized sample picker + OCR panel.
 * Right: legal compliance checks (Điều 59, 650–651, 615, Nhóm 4) + pass/block status.
 */
export function NotaryStep({ detail }: { detail: RunDetailResponse }) {
  const { actorRole, openEstatePhase2 } = useWorkspace();
  const { goNext, openRun } = useNavigation();
  const [openingPhase2, setOpeningPhase2] = useState(false);
  const state = deriveNotaryState(detail);
  const phase1Root = isCompletedPhase1Root(detail);
  const child = phase1Root ? estatePhase2Child(detail) : null;
  const openPhase2Lock = phase1Root && !child ? permissionLock(actorRole, 'OPEN_ESTATE_PHASE2') : null;

  useWizardGuard(!phase1Root && state.pendingOcr, 'Kết quả OCR văn bản công chứng chưa được xác nhận');
  useWizardAction(
    phase1Root
      ? {
          label: child ? GO_PHASE2_CHILD_LABEL : OPEN_PHASE2_LABEL,
          disabled: !child && openPhase2Lock !== null,
          disabledReason: openPhase2Lock ?? undefined,
          loading: openingPhase2,
          onClick: () => {
            if (child) {
              openRun(child.run_id, 'estate-notary');
              return;
            }
            setOpeningPhase2(true);
            void openEstatePhase2(detail.run.run_id)
              .catch((err: unknown) => notifyApiError(toApiError(err), 'Không mở được bước chi trả thừa kế'))
              .finally(() => setOpeningPhase2(false));
          },
        }
      : {
          label: 'Xác nhận OCR & Tiếp tục',
          onClick: goNext,
          disabled: state.disabledReason !== null,
          disabledReason: state.disabledReason ?? undefined,
        },
  );

  const ready = !phase1Root && state.disabledReason === null;

  return (
    <StepGrid cols="6:4">
      <StepPane>
        <NotarySamplePicker detail={detail} />
        <VisionOcrPanel
          detail={detail}
          target="PB4_NOTARIZED"
          title="Văn bản thỏa thuận phân chia di sản (đã công chứng)"
          description="Kiểm tra ngày niêm yết, ngày công chứng và tỷ lệ hưởng của từng người thừa kế."
        />
      </StepPane>

      <StepPane className="pb-12">
        {phase1Root && (
          <div
            role="note"
            className="type-caption flex items-start gap-2 rounded-xl border border-info-border bg-info-bg px-3 py-2.5 text-info-text"
          >
            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>
              Việc tạm khóa ví đã hoàn tất trên hồ sơ này. Hãy bấm nút bên dưới để{' '}
              {child ? 'chuyển sang hồ sơ chi trả thừa kế' : 'mở hồ sơ chi trả thừa kế mới'} rồi xác nhận văn bản công
              chứng trên hồ sơ đó.
            </p>
          </div>
        )}
        {!phase1Root && state.blocked && <BlockerBox state={state} />}
        {ready && (
          <div
            role="status"
            className="type-caption flex items-start gap-2 rounded-xl border border-success-border bg-success-bg px-3 py-2.5 text-success-text"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>
              Văn bản công chứng đã được xác nhận và đạt toàn bộ kiểm tra pháp lý. Bấm Tiếp tục để HTKH tuyến dưới trình
              Hội sở và Hội sở ký duyệt giải ngân.
            </p>
          </div>
        )}
        <EstateLegalPolicyCard policy={detail.policyEvaluation} phase2={isEstatePhase2(detail)} />
      </StepPane>
    </StepGrid>
  );
}
