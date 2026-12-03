import { RBAC_PII_POLICY, type ActorRole } from '@shared/types';

export function maskNationalId(raw: string): string {
  if (raw.length <= 4) return '***';
  if (raw.length <= 9) return `${raw.slice(0, 3)}***${raw.slice(-3)}`;
  return `${raw.slice(0, 3)}******${raw.slice(-3)}`;
}

export function maskPhone(raw: string): string {
  if (raw.length <= 6) return '***';
  return `${raw.slice(0, 3)}****${raw.slice(-3)}`;
}

/** Keeps surname, masks remaining words to initial + `**` (e.g. "Trần Văn Bình" → "Trần V** B**"). */
export function maskHolderName(raw: string): string {
  const parts = raw.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '***';
  if (parts.length === 1) return `${parts[0].slice(0, 1)}**`;
  return [parts[0], ...parts.slice(1).map((p) => `${p.slice(0, 1)}**`)].join(' ');
}

export function maskBankAccount(raw: string, mode: 'partial' | 'redact'): string {
  if (mode === 'redact') return 'REDACTED';
  return `****${raw.slice(-4)}`;
}

/** Sandbox device-risk heuristic: emulator, rogue or shared mule devices. */
export function isAnomalousDevice(fingerprint: string): boolean {
  return fingerprint.includes('rogue') || fingerprint.includes('emulator') || fingerprint.includes('mule');
}

export function maskDeviceFingerprint(raw: string, mode: 'summary' | 'full_hash' | 'redact'): string {
  if (mode === 'redact') return 'REDACTED';
  if (mode === 'full_hash') return raw;
  return isAnomalousDevice(raw) ? 'NEW_DEVICE: true (ANOMALY)' : 'NEW_DEVICE: false';
}

export function applyRbacPiiMask<T>(payload: T, actorRole: ActorRole): T {
  const policy = RBAC_PII_POLICY[actorRole];

  const visit = (node: unknown): unknown => {
    if (Array.isArray(node)) {
      return node.map(visit);
    }
    if (node && typeof node === 'object') {
      const copy: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
        if (typeof value === 'string') {
          if (
            (key === 'national_id' || key === 'national_id_12' || key === 'owner_cccd' || key === 'nationalId') &&
            policy.maskNationalId
          ) {
            copy[key] = actorRole === 'CUSTOMER_HANDOFF' ? `*********${value.slice(-3)}` : maskNationalId(value);
            continue;
          }
          // AUDIT ESTATE_CLAIM echoes the lookup key, which is a raw CCCD/CMND when staff query by ID.
          // Opaque references (CIF-*) stay readable.
          if (key === 'nationalIdOrCif' && policy.maskNationalId && /^\d{9,12}$/.test(value.trim())) {
            copy[key] = actorRole === 'CUSTOMER_HANDOFF' ? `*********${value.trim().slice(-3)}` : maskNationalId(value.trim());
            continue;
          }
          if (key === 'legacy_cmnd_9' && policy.maskNationalId) {
            copy[key] = maskNationalId(value);
            continue;
          }
          // Biometric template reference: only Tier 2 (audited full-PII view) may read it. Tier 1, the
          // Customer Handoff and every LLM prompt (sanitized as CSKH_TIER1) get a fixed placeholder.
          if (key === 'biometric_template_hash' && policy.maskNationalId) {
            copy[key] = 'REDACTED';
            continue;
          }
          if ((key === 'phone' || key === 'new_phone_input') && policy.maskPhone) {
            copy[key] = maskPhone(value);
            continue;
          }
          if (key === 'holder_name' && policy.maskHolderName) {
            copy[key] = maskHolderName(value);
            continue;
          }
          if (key === 'bank_account_no') {
            copy[key] = maskBankAccount(value, policy.maskBankAccount);
            continue;
          }
          if (key === 'device_fingerprint') {
            copy[key] = maskDeviceFingerprint(value, policy.deviceFingerprintView);
            continue;
          }
        }
        copy[key] = visit(value);
      }
      return copy;
    }
    return node;
  };

  return visit(payload) as T;
}
