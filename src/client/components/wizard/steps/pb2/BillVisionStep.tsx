import type { RunDetailResponse } from '@shared/types';
import { Info } from 'lucide-react';
import { BillVisionPanel } from '@client/components/case/playbooks/ReconcileFakeBillView';
import { Card } from '@client/components/ui';
import { useNavigation } from '@client/navigation/navigation-context';
import { useWizardAction, useWizardGuard } from '../../wizard-controls';
import { billOcrState, hasPendingBillOcr, hasReconcileEvidence, OCR_REQUIRED_REASON } from './pb2-logic';

/** PB2 step 1 (Đọc bill): 6:4 split with bill preview/upload on left, OCR fields & confirm on right. */
export function BillVisionStep({ detail }: { detail: RunDetailResponse }) {
  const { goNext } = useNavigation();
  const state = billOcrState(detail);
  const pending = hasPendingBillOcr(detail);
  const canSkip = hasReconcileEvidence(detail);
  const canContinue = (state === 'CONFIRMED' || canSkip) && !pending;

  useWizardGuard(pending, 'Kết quả OCR ảnh bill chưa được xác nhận');
  useWizardAction({
    label: state === 'CONFIRMED' ? 'Tiếp tục' : 'Tiếp tục (dùng kết quả có sẵn)',
    onClick: goNext,
    disabled: !canContinue,
    disabledReason: pending ? 'Hãy xác nhận kết quả OCR đang chờ trước' : OCR_REQUIRED_REASON,
  });

  const skipNotice = canSkip ? (
    <Card padding="sm" className="border-info-border bg-info-bg text-xs text-info-text">
      <div className="flex items-start gap-2">
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>
          Hồ sơ này đã có sẵn kết quả đối chiếu trên sổ cái. Có thể bấm Tiếp tục ngay hoặc quét lại ảnh bill để kiểm
          tra thêm.
        </p>
      </div>
    </Card>
  ) : undefined;

  return <BillVisionPanel detail={detail} layout="split" extraRight={skipNotice} />;
}
