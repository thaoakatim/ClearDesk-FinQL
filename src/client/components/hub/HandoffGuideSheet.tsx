import { Smartphone } from 'lucide-react';
import { BottomSheet, Button, IconTile } from '@client/components/ui';
import { FEATURE_TITLES } from '@client/lib/copy/terms';
import { SCENARIO_OPTIONS } from './scenario-catalog';
import { SheetHeader } from './SheetHeader';

const TITLE_ID = 'handoff-guide-title';

/** The sample ticket that ends with a customer link waiting. */
const CLEAN_MERGE_LABEL = SCENARIO_OPTIONS.find((s) => s.id === 'duplicate-clean')?.label ?? FEATURE_TITLES.pb1;

const HOW_TO_STEPS: readonly string[] = [
  `Nạp ticket mẫu “${CLEAN_MERGE_LABEL}” (nhóm ${FEATURE_TITLES.pb1}).`,
  'Ở màn “Xem xét và ký duyệt”, ký duyệt để hệ thống thực hiện hợp nhất và tạo liên kết cho khách.',
  `Mở lại “${FEATURE_TITLES.handoff}” ngay tại đây, hoặc ở màn “Thực hiện và khách xác thực” của quy trình.`,
];

export interface HandoffGuideSheetProps {
  open: boolean;
  onClose: () => void;
  onOpenScenarioPicker: () => void;
}

/** Shown when no ticket has a customer link waiting: explains how to create one. */
export function HandoffGuideSheet({ open, onClose, onOpenScenarioPicker }: HandoffGuideSheetProps) {
  return (
    <BottomSheet open={open} onClose={onClose} labelledBy={TITLE_ID} centerOnDesktop desktopWidth={480}>
      <SheetHeader
        titleId={TITLE_ID}
        title="Chưa có khách nào đang chờ xác thực"
        subtitle={`“${FEATURE_TITLES.handoff}” chỉ mở được sau khi một ticket hợp nhất ví được ký duyệt.`}
        onClose={onClose}
        closeLabel="Đóng hướng dẫn"
        leading={<IconTile icon={Smartphone} size={44} tint="success" />}
      />
      <ol className="space-y-2.5 px-5 pb-4 pt-1">
        {HOW_TO_STEPS.map((text, index) => (
          <li key={text} className="flex items-start gap-3">
            <span
              aria-hidden="true"
              className="num-tabular inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-momo-pink-minus2 text-xs font-bold text-momo-pink-plus2"
            >
              {index + 1}
            </span>
            <span className="type-body text-ink-secondary">{text}</span>
          </li>
        ))}
      </ol>
      <div className="grid grid-cols-2 gap-2.5 px-5 pb-5">
        <Button variant="outline" size="lg" onClick={onClose}>
          Để sau
        </Button>
        <Button variant="primary" size="lg" onClick={onOpenScenarioPicker}>
          {FEATURE_TITLES.scenarios}
        </Button>
      </div>
    </BottomSheet>
  );
}
