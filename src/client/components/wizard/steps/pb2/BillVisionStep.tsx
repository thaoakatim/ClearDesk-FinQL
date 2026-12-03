import type { RunDetailResponse } from '@shared/types';
import { RunHeaderCard } from '@client/components/case/RunHeaderCard';
import { BillVisionPanel } from '@client/components/case/playbooks/ReconcileFakeBillView';
import { Button, Card } from '@client/components/ui';
import { useNavigation } from '@client/navigation/navigation-context';
import { useWizardAction, useWizardGuard } from '../../wizard-controls';
import { billOcrState, hasPendingBillOcr, hasReconcileEvidence, OCR_REQUIRED_REASON } from './pb2-logic';

/**
 * PB2 step 1: bill sample or upload, Vision OCR and the human confirmation. The confirm itself happens in
 * the OCR form (it calls the server and queues the RECONCILE TXN follow-up); this step only gates "next".
 */
export function BillVisionStep({ detail }: { detail: RunDetailResponse }) {
  const { goNext } = useNavigation();
  const ocr = billOcrState(detail);
  const confirmed = ocr === 'CONFIRMED';
  // The scenario may have injected the TXN already: then a ledger result exists without any OCR.
  const canSkip = !confirmed && hasReconcileEvidence(detail);

  useWizardGuard(hasPendingBillOcr(detail), 'Kết quả OCR chưa được xác nhận');
  useWizardAction({
    label: 'Xác nhận OCR & Tiếp tục',
    disabled: !confirmed,
    disabledReason: OCR_REQUIRED_REASON,
    onClick: goNext,
  });

  return (
    <div className="space-y-3">
      <RunHeaderCard detail={detail} />
      <BillVisionPanel detail={detail} />
      {canSkip && (
        <Card padding="sm" surface="subtle" className="flex flex-wrap items-center justify-between gap-3">
          <p className="type-caption min-w-0 flex-1 text-ink-secondary">
            Hồ sơ này đã có kết quả đối soát RECONCILE TXN từ kịch bản, nên bạn có thể đi tiếp mà không cần đọc ảnh Bill.
          </p>
          <Button variant="outline" size="md" onClick={goNext}>
            Bỏ qua OCR & Tiếp tục
          </Button>
        </Card>
      )}
    </div>
  );
}
