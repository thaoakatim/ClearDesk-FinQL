import type { RunDetailResponse } from '@shared/types';
import { Info } from 'lucide-react';
import { EstateAlertBanner } from '@client/components/case/estate/EstateAlertBanner';
import { VisionOcrPanel } from '@client/components/case/ocr/VisionOcrPanel';
import { Card } from '@client/components/ui';
import { useNavigation } from '@client/navigation/navigation-context';
import { useWizardAction, useWizardGuard } from '../../wizard-controls';
import { DeathCertVerifyForm } from './DeathCertVerifyForm';
import { deriveIntakeState } from './pb4-step-state';

/**
 * PB4 step 1 ("Tiếp nhận và xác minh giấy chứng tử"): 6:4 split fitting one desktop viewport.
 * Left: compact post-mortem draining alert (if any) + death-certificate preview/samples/upload.
 * Right: OCR result + 7-field verification form (comparing fullName & nationalId with subject profile).
 */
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

  const infoNote =
    !state.deathCertConfirmed && !state.pendingOcr ? (
      <Card padding="sm" className="border-info-border bg-info-bg text-xs text-info-text">
        <div className="flex items-start gap-2">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            Đọc và đối chiếu 7 thông tin trên giấy chứng tử để cập nhật ngày hiệu lực kiểm kê tài sản. Kịch bản mẫu đã
            có sẵn kết quả kiểm kê nên bạn cũng có thể bấm Tiếp tục.
          </p>
        </div>
      </Card>
    ) : undefined;

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <EstateAlertBanner detail={detail} compact />
      <div className="min-h-0 flex-1">
        <VisionOcrPanel
          detail={detail}
          target="PB4_DEATH_CERT"
          title="Tiếp nhận và xác minh giấy chứng tử (OCR)"
          description="Chọn ảnh mẫu hoặc tải lên giấy chứng tử để quét và đối chiếu với hồ sơ khách hàng."
          layout="split"
          extraRight={infoNote}
          renderConfirmForm={({ result, lock, submitting, onConfirm }) => (
            <DeathCertVerifyForm
              key={`${result.taskId}|${JSON.stringify(result.confirmedFields ?? result.fields)}`}
              result={result}
              ticketSubjectRef={detail.ticket.subject_ref_id}
              estateSubject={detail.estateSubject}
              lock={lock}
              submitting={submitting}
              onConfirm={onConfirm}
            />
          )}
        />
      </div>
    </div>
  );
}
