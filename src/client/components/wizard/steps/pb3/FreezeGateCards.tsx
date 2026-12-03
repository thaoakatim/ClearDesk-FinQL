import { useRef } from 'react';
import type { MoneyTrailGraph } from '@shared/types';
import { PERMISSION_MATRIX } from '@shared/permissions';
import { defaultPersonaForRole, type StaffPersona } from '@shared/personas';
import { ShieldCheck, ShieldOff, UserCog } from 'lucide-react';
import { Button, Card, Modal, Pill } from '@client/components/ui';
import type { FreezeScope } from '@client/components/case/playbooks/money-trail-model';

/** What the emergency freeze will leave alone: the traced victim wallet and `is_sensitive_flagged` accounts. */
export function NotFrozenCard({ graph, scope }: { graph: MoneyTrailGraph | null; scope: FreezeScope | null }) {
  const sensitive = (scope?.excluded ?? []).filter((e) => e.reason === 'SENSITIVE').map((e) => e.id);
  const victim = graph?.rootAccountId ?? null;

  return (
    <Card surface="subtle" className="space-y-2.5 text-sm" aria-label="Tài khoản không bị phong tỏa">
      <div className="type-card-label flex items-center gap-1.5 text-ink">
        <ShieldCheck aria-hidden="true" className="size-4 text-success-solid" />
        Sẽ KHÔNG bị phong tỏa
      </div>
      <ul className="space-y-1.5">
        <li className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3 py-2">
          <span className="min-w-0">
            <span className="block type-caption font-semibold text-ink">Ví nạn nhân (gốc truy vết)</span>
            <span className="block break-all font-mono text-[13px] text-ink-secondary">{victim ?? 'Chưa xác định'}</span>
          </span>
          <Pill tone="brand">Được bảo vệ</Pill>
        </li>
        <li className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3 py-2">
          <span className="min-w-0">
            <span className="block type-caption font-semibold text-ink">Tài khoản nhạy cảm (is_sensitive_flagged)</span>
            <span className="block break-all font-mono text-[13px] text-ink-secondary">
              {sensitive.length > 0 ? sensitive.join(', ') : 'Không có trong phạm vi truy vết này (ví dụ: ACC-VIP-999)'}
            </span>
          </span>
          <Pill tone="warning">NĐ 13/2023</Pill>
        </li>
      </ul>
      <p className="type-caption text-ink-secondary">
        Máy chủ lọc lại hai nhóm này một lần nữa ngay trước khi ghi, nên dù danh sách trên màn hình có sai lệch thì chúng
        vẫn không bị khóa.
      </p>
    </Card>
  );
}

/**
 * Shown to a Tier 1 viewer: the freeze needs Risk Ops Hội sở. The step stays readable; the button
 * switches the tab to the default Tier 2 persona (the switch is audited by the workspace).
 */
export function Tier2Prompt({ persona, onSwitch }: { persona: StaffPersona; onSwitch: (personaId: string) => void }) {
  const tier2 = defaultPersonaForRole('RISK_OPS_TIER2');
  return (
    <Card
      role="status"
      surface="subtle"
      className="space-y-2.5 border-warning-border! bg-warning-bg! text-sm"
      aria-label="Cần vai trò Tier 2"
    >
      <div className="flex items-start gap-2 text-warning-text">
        <ShieldOff aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning-solid" />
        <div className="min-w-0 space-y-1">
          <div className="font-semibold">Chỉ Risk Ops Hội sở (Tier 2) được kích hoạt phong tỏa</div>
          <p className="type-caption">
            Bạn đang thao tác với tư cách <span className="font-semibold">{persona.displayName}</span> ({persona.title}).
            Bạn vẫn xem được toàn bộ phạm vi bên trên. {PERMISSION_MATRIX.APPROVE_PB3_EMERGENCY_FREEZE.deniedReason}
          </p>
        </div>
      </div>
      <Button
        variant="secondary-brand"
        size="md"
        leftIcon={<UserCog aria-hidden="true" className="size-4" />}
        onClick={() => onSwitch(tier2.id)}
      >
        Chuyển sang {tier2.displayName} (Tier 2)
      </Button>
    </Card>
  );
}

const REJECT_TITLE_ID = 'pb3-reject-title';
const REJECT_BODY_ID = 'pb3-reject-body';

/** Confirmation before rejecting the freeze. Keeping the case is the safe default (initial focus, Escape). */
export function RejectFreezeModal({
  open,
  onKeep,
  onReject,
}: {
  open: boolean;
  onKeep: () => void;
  onReject: () => void;
}) {
  const keepRef = useRef<HTMLButtonElement>(null);
  return (
    <Modal
      open={open}
      onClose={onKeep}
      width={400}
      labelledBy={REJECT_TITLE_ID}
      describedBy={REJECT_BODY_ID}
      initialFocusRef={keepRef}
      className="p-6"
    >
      <h2 id={REJECT_TITLE_ID} className="text-lg font-bold leading-snug text-ink">
        Từ chối phong tỏa khẩn cấp?
      </h2>
      <p id={REJECT_BODY_ID} className="mt-2 text-sm leading-normal text-ink-secondary">
        Hồ sơ sẽ kết thúc và không ví nào bị khóa. Các ví đích vẫn có thể tiếp tục nhận và rút tiền. Hành động này được
        ghi vào nhật ký kiểm toán.
      </p>
      <div className="mt-6 grid grid-cols-2 gap-[10px]">
        <Button variant="exit" size="lg" onClick={onReject}>
          Từ chối hồ sơ
        </Button>
        <Button ref={keepRef} variant="primary" size="lg" onClick={onKeep}>
          Giữ hồ sơ
        </Button>
      </div>
    </Modal>
  );
}
