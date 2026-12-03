import { CheckCircle2, Lock } from 'lucide-react';
import { can, PERMISSION_ACTIONS, PERMISSION_MATRIX } from '@shared/permissions';
import { ROLE_LABELS } from '@shared/types';
import { Card } from '@client/components/ui';
import { useWorkspace } from '@client/context/workspace-context';

/**
 * "Vai trò này làm được gì" (F11). Computed from the shared PERMISSION_MATRIX + can(), the same table the server checks,
 * so this list can never disagree with a 403. The actions are listed by their plain-Vietnamese `label`; the action codes
 * stay out of sight. What is not allowed comes with the reason the server would give.
 */
export function RolePermissionsSection() {
  const { persona } = useWorkspace();
  const rows = PERMISSION_ACTIONS.map((action) => ({
    action,
    rule: PERMISSION_MATRIX[action],
    allowed: can(persona.role, action),
  }));
  const allowed = rows.filter((r) => r.allowed);
  const locked = rows.filter((r) => !r.allowed);

  return (
    <Card as="section" aria-labelledby="profile-permissions-title" padding="none" className="@container p-3.5">
      <h2 id="profile-permissions-title" className="type-h2 text-ink">
        Vai trò này làm được gì
      </h2>
      <p className="type-caption mt-0.5 text-ink-muted">
        {persona.displayName} · {ROLE_LABELS[persona.role].title}
      </p>

      <div className="mt-2.5 space-y-1.5">
        <div className="type-micro text-success-text">Được phép ({allowed.length})</div>
        <ul className="grid gap-x-4 gap-y-1 @md:grid-cols-2">
          {allowed.map(({ action, rule }) => (
            <li key={action} className="flex items-start gap-2 text-[12.5px] leading-snug text-ink">
              <CheckCircle2 aria-hidden="true" className="mt-px size-4 shrink-0 text-success-solid" />
              <span className="min-w-0">{rule.label}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-2.5 space-y-1.5">
        <div className="type-micro text-warning-text">Không được phép ({locked.length})</div>
        {locked.length === 0 && (
          <p className="type-caption text-ink-muted">Không có thao tác nào bị khóa với vai trò này.</p>
        )}
        <ul className="space-y-1.5">
          {locked.map(({ action, rule }) => (
            <li
              key={action}
              className="flex items-start gap-2 rounded-squircle border border-warning-border bg-warning-bg px-2.5 py-1.5"
            >
              <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning-solid" />
              <div className="min-w-0">
                <div className="text-[12.5px] leading-snug text-ink">{rule.label}</div>
                <div className="text-xs leading-snug text-warning-text">{rule.deniedReason}</div>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}
