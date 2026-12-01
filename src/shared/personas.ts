import type { StaffRole } from './types/rbac';

/**
 * Fixed demo personas (H14-a, vision-scope §3.1). 100% synthetic names. There is no `users` table
 * and no login: production identity comes from MoMo's SSO, which replaces `resolveActor` on the
 * server. Each persona has exactly one role, so the role is always derived from the persona.
 */
export interface StaffPersona {
  /** Stable id written to audit_logs.actor_id and approvals.approver_id. */
  id: string;
  displayName: string;
  role: StaffRole;
  /** Vietnamese job title shown next to the name. */
  title: string;
}

export const STAFF_PERSONAS: readonly StaffPersona[] = [
  // The default persona of each role keeps the pre-persona actor id (`staff-<role>`).
  { id: 'staff-cskh_tier1', displayName: 'Nguyễn Thu Trang', role: 'CSKH_TIER1', title: 'HTKH Tuyến dưới (Quầy giao dịch)' },
  { id: 'staff-cskh_tier1-bao', displayName: 'Phạm Quốc Bảo', role: 'CSKH_TIER1', title: 'HTKH Tổng đài Hotline' },
  { id: 'staff-risk_ops_tier2', displayName: 'Hoàng Đức Minh', role: 'RISK_OPS_TIER2', title: 'Risk Ops Hội sở' },
  { id: 'staff-legal_tier2-linh', displayName: 'Đặng Khánh Linh', role: 'RISK_OPS_TIER2', title: 'Pháp chế Hội sở' },
];

export const DEFAULT_PERSONA_ID_BY_ROLE: Readonly<Record<StaffRole, string>> = {
  CSKH_TIER1: 'staff-cskh_tier1',
  RISK_OPS_TIER2: 'staff-risk_ops_tier2',
};

export function findPersona(personaId: string): StaffPersona | undefined {
  return STAFF_PERSONAS.find((p) => p.id === personaId);
}

export function defaultPersonaForRole(role: StaffRole): StaffPersona {
  const persona = findPersona(DEFAULT_PERSONA_ID_BY_ROLE[role]);
  if (!persona) throw new Error(`No default persona for role ${role}`);
  return persona;
}

/** Display name for an audit/approval actor id; unknown ids (workers, agents) are shown as-is. */
export function personaDisplayName(actorId: string): string {
  return findPersona(actorId)?.displayName ?? actorId;
}
