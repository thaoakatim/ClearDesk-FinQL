import { useRef } from 'react';
import type { MoneyTrailGraph } from '@shared/types';
import { PERMISSION_MATRIX } from '@shared/permissions';
import { defaultPersonaForRole, type StaffPersona } from '@shared/personas';
import { ShieldCheck, ShieldOff, UserCog } from 'lucide-react';
import { Button, Card, Modal, Pill } from '@client/components/ui';
import { walletDisplayName, walletPhoneSuffix, type FreezeScope } from '@client/components/case/playbooks/money-trail-model';

/** What the emergency freeze will leave alone: the traced victim wallet and protected accounts. */
export function NotFrozenCard({ graph, scope }: { graph: MoneyTrailGraph | null; scope: FreezeScope | null }) {
  const sensitive = (scope?.excluded ?? []).filter((e) => e.reason === 'SENSITIVE').map((e) => e.id);
  const victimId = graph?.rootAccountId ?? null;
  const victimWallet = victimId ? (graph?.wallets ?? []).find((w) => w.account_id === victimId) : null;
  const victimLabel = victimWallet
    ? `${walletDisplayName({ id: victimWallet.account_id, holderName: victimWallet.holder_name })} ${walletPhoneSuffix(victimWallet.phone) ?? ''}`.trim()
    : (victimId ?? 'Chưa xác định');

  return (
    <Card className="space-y-2.5 border-success-border bg-success-bg/30 text-sm" aria-label="Ví được bảo vệ">
      <div className="type-card-label flex items-center gap-1.5 text-success-text">
        <ShieldCheck aria-hidden="true" className="size-4 text-success-solid" />
        Ví được bảo vệ (không bị khóa)
      </div>
      <ul className="space-y-1.5">
        <li className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-success-border/60 bg-surface px-3 py-2">
          <span className="min-w-0">
            <span className="block type-caption font-semibold text-ink">Ví nạn nhân</span>
            <span className="block text-[13px] font-medium text-ink-secondary">
              {victimLabel}
              {victimId && <span className="ml-1.5 font-mono text-xs text-ink-muted">· {victimId}</span>}
            </span>
          </span>
          <Pill tone="success">Được bảo vệ</Pill>
        </li>
        <li className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-success-border/60 bg-surface px-3 py-2">
          <span className="min-w-0">
            <span className="block type-caption font-semibold text-ink">Tài khoản được bảo vệ đặc biệt</span>
            <span className="block break-all text-[12px] text-ink-secondary">
              {sensitive.length > 0 ? sensitive.join(', ') : 'Không có trong phạm vi truy vết này'}
            </span>
          </span>
          <Pill tone="warning">Nghị định 13/2023</Pill>
        </li>
      </ul>
    </Card>
  );
}

/**
 * Shown to a Tier 1 viewer: the freeze needs Risk Ops Hội sở.
 */
export function Tier2Prompt({ persona, onSwitch }: { persona: StaffPersona; onSwitch: (personaId: string) => void }) {
  const tier2 = defaultPersonaForRole('RISK_OPS_TIER2');
  return (
    <Card
      role="status"
      surface="subtle"
      className="space-y-2.5 border-warning-border! bg-warning-bg! text-sm"
      aria-label="Cần quyền Risk Ops Hội sở"
    >
      <div className="flex items-start gap-2 text-warning-text">
        <ShieldOff aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning-solid" />
        <div className="min-w-0 space-y-1">
          <div className="font-semibold">Chỉ Risk Ops Hội sở được xác nhận khóa ví</div>
          <p className="type-caption">
            Bạn đang thao tác với tư cách <span className="font-semibold">{persona.displayName}</span> ({persona.title}).{' '}
            {PERMISSION_MATRIX.APPROVE_PB3_EMERGENCY_FREEZE.deniedReason}
          </p>
        </div>
      </div>
      <Button
        variant="secondary-brand"
        size="md"
        leftIcon={<UserCog aria-hidden="true" className="size-4" />}
        onClick={() => onSwitch(tier2.id)}
      >
        Chuyển sang {tier2.displayName} (Risk Ops Hội sở)
      </Button>
    </Card>
  );
}

const REJECT_TITLE_ID = 'pb3-reject-title';
const REJECT_BODY_ID = 'pb3-reject-body';

/** Confirmation before rejecting the freeze. */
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
        Từ chối khóa ví?
      </h2>
      <p id={REJECT_BODY_ID} className="mt-2 text-sm leading-normal text-ink-secondary">
        Hồ sơ sẽ kết thúc và không ví nào bị khóa. Các ví nhận tiền vẫn có thể tiếp tục giao dịch. Quyết định này được ghi
        vào Audit log.
      </p>
      <div className="mt-6 grid grid-cols-2 gap-[10px]">
        <Button variant="danger" size="lg" onClick={onReject}>
          Từ chối hồ sơ
        </Button>
        <Button ref={keepRef} variant="outline" size="lg" onClick={onKeep}>
          Giữ hồ sơ
        </Button>
      </div>
    </Modal>
  );
}
