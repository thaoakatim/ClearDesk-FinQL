import { ROLE_LABELS, type ActorRole } from '@shared/types';

const ROLE_STYLES: Record<ActorRole, string> = {
  CSKH_TIER1: 'border-sky-700/60 bg-sky-950/60 text-sky-300',
  RISK_OPS_TIER2: 'border-amber-700/60 bg-amber-950/60 text-amber-300',
  CUSTOMER_HANDOFF: 'border-pink-700/60 bg-pink-950/60 text-pink-300',
};

function roleTitle(role: ActorRole): string {
  return role === 'CUSTOMER_HANDOFF' ? 'Khách hàng' : ROLE_LABELS[role].title;
}

export function RoleBadge({ role, withScope = false }: { role: ActorRole; withScope?: boolean }) {
  const scope = role === 'CUSTOMER_HANDOFF' ? null : ROLE_LABELS[role].badge;
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded border px-1.5 py-0.5 text-[10px] font-semibold ${ROLE_STYLES[role]}`}
    >
      {roleTitle(role)}
      {withScope && scope && <span className="font-normal opacity-80">· {scope}</span>}
    </span>
  );
}
