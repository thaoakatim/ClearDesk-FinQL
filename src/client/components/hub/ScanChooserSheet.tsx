import type { PlaybookType } from '@shared/types';
import { FileCheck2, ScanLine, ScanSearch, type LucideIcon } from 'lucide-react';
import { BottomSheet, IconTile, InteractiveCard, type IconTileTint } from '@client/components/ui';
import { QUICK_ACTION_LABELS } from '@client/lib/copy/terms';
import { SheetHeader } from './SheetHeader';

const TITLE_ID = 'scan-chooser-title';

interface ScanOption {
  playbook: PlaybookType;
  title: string;
  description: string;
  icon: LucideIcon;
  tint: IconTileTint;
}

const SCAN_OPTIONS: readonly ScanOption[] = [
  {
    playbook: 'PLAYBOOK_2_RECONCILE',
    title: 'Bill / biên lai chuyển tiền',
    description: 'Đọc bill bằng OCR, đối chiếu 3 bên: Ví, NAPAS, cửa hàng, và phát hiện bill giả mạo.',
    icon: ScanSearch,
    tint: 'info',
  },
  {
    playbook: 'PLAYBOOK_4_ESTATE',
    title: 'Giấy tờ thừa kế',
    description: 'Giấy chứng tử hoặc văn bản công chứng thỏa thuận phân chia di sản.',
    icon: FileCheck2,
    tint: 'brand',
  },
];

export interface ScanChooserSheetProps {
  open: boolean;
  onClose: () => void;
  onChoose: (playbook: PlaybookType) => void;
}

/** `Quét giấy tờ (OCR)`: picks the workflow whose first screen is the OCR scan. */
export function ScanChooserSheet({ open, onClose, onChoose }: ScanChooserSheetProps) {
  return (
    <BottomSheet open={open} onClose={onClose} labelledBy={TITLE_ID} centerOnDesktop desktopWidth={480}>
      <SheetHeader
        titleId={TITLE_ID}
        title={QUICK_ACTION_LABELS.scan}
        subtitle="Chọn loại giấy tờ cần quét. Kết quả OCR luôn cần nhân viên xác nhận."
        onClose={onClose}
        closeLabel="Đóng lựa chọn quét giấy tờ"
        leading={<IconTile icon={ScanLine} size={44} tint="brand" />}
      />
      <ul className="space-y-2.5 px-5 pb-5 pt-1">
        {SCAN_OPTIONS.map((option) => (
          <li key={option.playbook}>
            <InteractiveCard
              padding="none"
              onClick={() => onChoose(option.playbook)}
              aria-label={`${option.title}. ${option.description}`}
              className="flex! min-h-[64px] items-center gap-3 rounded-tile! px-3.5 py-3"
            >
              <IconTile icon={option.icon} size={44} tint={option.tint} />
              <span className="min-w-0">
                <span className="block text-sm font-semibold leading-[1.35] text-ink">{option.title}</span>
                <span className="type-caption mt-0.5 block text-ink-muted">{option.description}</span>
              </span>
            </InteractiveCard>
          </li>
        ))}
      </ul>
    </BottomSheet>
  );
}
