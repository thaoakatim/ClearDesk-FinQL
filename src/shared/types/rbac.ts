export type StaffRole = 'CSKH_TIER1' | 'RISK_OPS_TIER2' | 'COUNTER_KYB';

export type ActorRole = StaffRole | 'CUSTOMER_HANDOFF';

export type SensitivityLevel = 'PUBLIC_OPS' | 'PII_SENSITIVE' | 'HIGH_RISK_ATO';

export interface PiiMaskConfig {
  role: ActorRole;
  maskNationalId: boolean;
  maskPhone: boolean;
  maskBankAccount: 'partial' | 'redact';
  deviceFingerprintView: 'summary' | 'full_hash' | 'redact';
  auditOnUnmaskedRead: boolean;
}

export const RBAC_PII_POLICY: Record<ActorRole, PiiMaskConfig> = {
  CSKH_TIER1: {
    role: 'CSKH_TIER1',
    maskNationalId: true,
    maskPhone: true,
    maskBankAccount: 'partial',
    deviceFingerprintView: 'summary',
    auditOnUnmaskedRead: false,
  },
  COUNTER_KYB: {
    role: 'COUNTER_KYB',
    maskNationalId: true,
    maskPhone: true,
    maskBankAccount: 'redact',
    deviceFingerprintView: 'summary',
    auditOnUnmaskedRead: false,
  },
  RISK_OPS_TIER2: {
    role: 'RISK_OPS_TIER2',
    maskNationalId: false,
    maskPhone: false,
    maskBankAccount: 'partial',
    deviceFingerprintView: 'full_hash',
    auditOnUnmaskedRead: true,
  },
  CUSTOMER_HANDOFF: {
    role: 'CUSTOMER_HANDOFF',
    maskNationalId: true,
    maskPhone: true,
    maskBankAccount: 'redact',
    deviceFingerprintView: 'redact',
    auditOnUnmaskedRead: false,
  },
};

export const ROLE_LABELS: Record<StaffRole, { title: string; badge: string }> = {
  CSKH_TIER1: { title: 'CSKH Tier 1', badge: 'Masked PII' },
  RISK_OPS_TIER2: { title: 'Risk Ops Tier 2', badge: 'Audited Full PII' },
  COUNTER_KYB: { title: 'Chuyên viên Quầy KYB', badge: 'Scoped Masked' },
};
