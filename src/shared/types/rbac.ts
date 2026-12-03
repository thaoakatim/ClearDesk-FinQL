export type StaffRole = 'CSKH_TIER1' | 'RISK_OPS_TIER2';

export type ActorRole = StaffRole | 'CUSTOMER_HANDOFF';

export type SensitivityLevel = 'PUBLIC_OPS' | 'PII_SENSITIVE' | 'HIGH_RISK_ATO';

export interface PiiMaskConfig {
  role: ActorRole;
  maskNationalId: boolean;
  maskPhone: boolean;
  maskHolderName: boolean;
  maskBankAccount: 'partial' | 'redact';
  deviceFingerprintView: 'summary' | 'full_hash' | 'redact';
  auditOnUnmaskedRead: boolean;
}

export const RBAC_PII_POLICY: Record<ActorRole, PiiMaskConfig> = {
  CSKH_TIER1: {
    role: 'CSKH_TIER1',
    maskNationalId: true,
    maskPhone: true,
    maskHolderName: true,
    maskBankAccount: 'partial',
    deviceFingerprintView: 'summary',
    auditOnUnmaskedRead: false,
  },
  RISK_OPS_TIER2: {
    role: 'RISK_OPS_TIER2',
    maskNationalId: false,
    maskPhone: false,
    maskHolderName: false,
    maskBankAccount: 'partial',
    deviceFingerprintView: 'full_hash',
    auditOnUnmaskedRead: true,
  },
  CUSTOMER_HANDOFF: {
    role: 'CUSTOMER_HANDOFF',
    maskNationalId: true,
    maskPhone: true,
    maskHolderName: true,
    maskBankAccount: 'redact',
    deviceFingerprintView: 'redact',
    auditOnUnmaskedRead: false,
  },
};

/**
 * Names of the two staff roles as the staff UI shows them (plan 05, section 2): `title` is the role name and `badge`
 * the one-line hint of what the role may see. Keep them equal to ROLE_NAMES and ROLE_HINTS in
 * src/client/lib/copy/terms.ts; tests/client-navigation.test.ts checks that they match.
 */
export const ROLE_LABELS: Record<StaffRole, { title: string; badge: string }> = {
  CSKH_TIER1: { title: 'HTKH tuyến dưới', badge: 'Xem thông tin đã che' },
  RISK_OPS_TIER2: { title: 'Risk Ops Hội sở', badge: 'Xem đầy đủ, có ghi Audit log' },
};
