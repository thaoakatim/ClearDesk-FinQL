import type { StaffRole } from '@shared/types';

/**
 * What each staff role sees of the customer's personal data, in plain words (the masks are RBAC_PII_POLICY in
 * @shared/types). The role names come from `ROLE_LABELS` (@shared/types), never from the role codes.
 */
export const ROLE_MASK_EXPLANATION: Readonly<Record<StaffRole, string>> = {
  CSKH_TIER1: 'CCCD và số điện thoại luôn được che (ví dụ 079******512, 090****456), chỉ xem phần cần thiết.',
  RISK_OPS_TIER2: 'Xem được CCCD và số điện thoại đầy đủ. Mỗi lần xem đều được ghi vào Audit log.',
};

export const STAFF_ROLES: readonly StaffRole[] = ['CSKH_TIER1', 'RISK_OPS_TIER2'];

/** "Nguyễn Thu Trang" -> "NT": first letter of the family name and of the given name. */
export function personaInitials(displayName: string): string {
  const words = displayName.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  const first = words[0].charAt(0);
  const last = words.length > 1 ? words[words.length - 1].charAt(0) : '';
  return (first + last).toLocaleUpperCase('vi-VN');
}
