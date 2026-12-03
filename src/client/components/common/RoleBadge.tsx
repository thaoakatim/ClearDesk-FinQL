import { ROLE_LABELS, type ActorRole } from '@shared/types';
import { Pill, type PillTone } from '@client/components/ui';

const ROLE_TONES: Record<ActorRole, PillTone> = {
  CSKH_TIER1: 'info',
  RISK_OPS_TIER2: 'brand',
  CUSTOMER_HANDOFF: 'success',
};

function roleTitle(role: ActorRole): string {
  return role === 'CUSTOMER_HANDOFF' ? 'Khách hàng' : ROLE_LABELS[role].title;
}

export function RoleBadge({ role, withScope = false }: { role: ActorRole; withScope?: boolean }) {
  const scope = role === 'CUSTOMER_HANDOFF' ? null : ROLE_LABELS[role].badge;
  return (
    <Pill tone={ROLE_TONES[role]}>
      {roleTitle(role)}
      {withScope && scope && <span className="font-normal opacity-80">· {scope}</span>}
    </Pill>
  );
}
