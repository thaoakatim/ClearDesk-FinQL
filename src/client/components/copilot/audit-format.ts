import { ROLE_LABELS, type AuditLog } from '@shared/types';
import { PERMISSION_MATRIX } from '@shared/permissions';
import { personaDisplayName } from '@shared/personas';
import { VISION_TARGET_LABELS } from '@client/lib/run-rules';

export type AuditTone = 'soc' | 'pii' | 'role' | 'ocr' | 'human' | 'default';

const ACTION_LABELS: Readonly<Record<string, string>> = {
  FINQL_EXECUTED: 'Thực thi FinQL (Read-Only)',
  SOC_INSIDER_THREAT_ALERT: 'Cảnh báo SOC: truy vấn ngoài phạm vi ticket (NĐ 13/2023)',
  PII_UNMASKED_VIEW: 'Xem PII không che (có kiểm toán)',
  ROLE_SWITCHED: 'Đổi người thao tác trên run',
  OCR_CONFIRMED_BY_HUMAN: 'Nhân viên xác nhận dữ liệu OCR',
  HUMAN_APPROVED: 'Nhân viên ký duyệt',
  HUMAN_REJECTED: 'Nhân viên từ chối',
  HUMAN_SUBMIT_TO_HQ_LEGAL: 'HTKH trình Hội sở',
  HUMAN_ESCALATE_TO_RISK: 'Chuyển Risk Ops Hội sở',
  ESCALATED_TO_PLAYBOOK_3: 'Chuyển cấp sang Playbook 3',
  ESCALATION_RUN_OPENED: 'Mở Run con Playbook 3',
  HANDOFF_TTL_EXPIRED: 'Liên kết khách hàng hết hạn (TTL Reaper)',
  SIMULATE_TTL_EXPIRY: 'Mô phỏng hết hạn TTL',
  SAGA_ROLLED_BACK: 'Saga hoàn nguyên',
  VISION_OK: 'OCR đọc ảnh thành công',
  VISION_FALLBACK: 'OCR chuyển chế độ dự phòng',
};

export function auditTone(action: string): AuditTone {
  if (action === 'SOC_INSIDER_THREAT_ALERT') return 'soc';
  if (action === 'PII_UNMASKED_VIEW') return 'pii';
  if (action === 'ROLE_SWITCHED') return 'role';
  if (action === 'OCR_CONFIRMED_BY_HUMAN') return 'ocr';
  if (action.startsWith('HUMAN_')) return 'human';
  return 'default';
}

export function auditActionLabel(action: string): string | null {
  return ACTION_LABELS[action] ?? null;
}

function str(detail: Record<string, unknown>, key: string): string | null {
  const value = detail[key];
  return typeof value === 'string' && value !== '' ? value : null;
}

function num(detail: Record<string, unknown>, key: string): number | null {
  const value = detail[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

function roleTitle(role: string | null): string {
  if (role === 'CSKH_TIER1' || role === 'RISK_OPS_TIER2') return ROLE_LABELS[role].title;
  return role ?? '?';
}

function targetLabel(target: string | null): string {
  if (target === 'PB2_BILL' || target === 'PB4_DEATH_CERT' || target === 'PB4_NOTARIZED') return VISION_TARGET_LABELS[target];
  return target ?? 'OCR';
}

function attemptedTargets(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (item === null || typeof item !== 'object') return [];
    const { field, value: v } = item as Record<string, unknown>;
    return typeof field === 'string' && typeof v === 'string' ? [`${field}=${v}`] : [];
  });
}

/** One readable Vietnamese line for the audit actions the judges look at (F7, F11). */
export function auditDetailLine(log: AuditLog): string | null {
  const d = log.detail_json ?? {};
  switch (log.action) {
    case 'ROLE_SWITCHED': {
      const from = str(d, 'from_persona_id');
      const to = str(d, 'to_persona_id');
      const count = num(d, 'switch_count');
      const window = num(d, 'window_seconds');
      const base = `${from ? personaDisplayName(from) : '?'} (${roleTitle(str(d, 'from_role'))}) → ${
        to ? personaDisplayName(to) : '?'
      } (${roleTitle(str(d, 'to_role'))})`;
      return count && count > 1 ? `${base} · gộp ${count} lần đổi trong ${window ?? 5} giây` : base;
    }
    case 'OCR_CONFIRMED_BY_HUMAN': {
      const changed = strings(d.changed_fields);
      const diffKeys = d.diff !== null && typeof d.diff === 'object' ? Object.keys(d.diff) : [];
      const edits = changed.length > 0 ? changed : diffKeys;
      return `${targetLabel(str(d, 'target'))} · ${edits.length > 0 ? `đã sửa: ${edits.join(', ')}` : 'giữ nguyên kết quả OCR'}`;
    }
    case 'SOC_INSIDER_THREAT_ALERT': {
      const who = str(d, 'actor_id');
      const targets = attemptedTargets(d.attempted_target);
      return [
        who ? `Người truy vấn: ${personaDisplayName(who)}` : null,
        targets.length > 0 ? `mục tiêu: ${targets.join(', ')}` : null,
        str(d, 'error_code'),
        str(d, 'regulation'),
      ]
        .filter((part): part is string => part !== null)
        .join(' · ');
    }
    case 'PII_UNMASKED_VIEW': {
      const views = num(d, 'view_count');
      const minutes = num(d, 'window_minutes');
      return [
        `Vai trò ${roleTitle(str(d, 'viewed_by_role'))}`,
        views ? `${views} lượt xem${minutes ? ` / ${minutes} phút` : ''}` : null,
        str(d, 'sensitivity_level'),
      ]
        .filter((part): part is string => part !== null)
        .join(' · ');
    }
    case 'ESCALATED_TO_PLAYBOOK_3': {
      const child = str(d, 'child_run_id');
      return child ? `Run con ${child}${str(d, 'trigger') ? ` · ${str(d, 'trigger')}` : ''}` : null;
    }
    case 'ESCALATION_RUN_OPENED': {
      const parent = str(d, 'parent_run_id');
      return parent ? `Từ run cha ${parent}` : null;
    }
    default: {
      if (!log.action.startsWith('HUMAN_')) return null;
      const permission = str(d, 'permission');
      const label = permission && Object.hasOwn(PERMISSION_MATRIX, permission)
        ? PERMISSION_MATRIX[permission as keyof typeof PERMISSION_MATRIX].label
        : permission;
      return [label ? `Quyền: ${label}` : null, str(d, 'approvalId')].filter((p): p is string => p !== null).join(' · ') || null;
    }
  }
}
