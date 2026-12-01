import { useEffect } from 'react';
import { CheckCircle2, Lock, X } from 'lucide-react';
import { can, PERMISSION_ACTIONS, PERMISSION_MATRIX } from '@shared/permissions';
import { useWorkspace } from '@client/context/workspace-context';
import { RoleBadge } from '@client/components/common/RoleBadge';

/**
 * "Vai trò này làm được gì?" (F11). Computed from the shared PERMISSION_MATRIX + can(), the same
 * table the server checks, so this list can never disagree with a 403.
 */
export function RolePermissionsPanel({ onClose }: { onClose: () => void }) {
  const { persona } = useWorkspace();
  const rows = PERMISSION_ACTIONS.map((action) => ({
    action,
    rule: PERMISSION_MATRIX[action],
    allowed: can(persona.role, action),
  }));
  const allowed = rows.filter((r) => r.allowed);
  const locked = rows.filter((r) => !r.allowed);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <section
      aria-label="Quyền của persona hiện tại"
      className="absolute right-4 top-full z-40 mt-2 max-h-[70vh] w-[460px] max-w-[calc(100vw-2rem)] overflow-y-auto rounded-xl border border-slate-700 bg-slate-900 p-4 text-xs shadow-2xl space-y-3"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold text-white">Vai trò này làm được gì?</h2>
          <div className="flex flex-wrap items-center gap-1.5 text-slate-300">
            <span className="font-medium">{persona.displayName}</span>
            <RoleBadge role={persona.role} withScope />
            <span className="text-slate-500">{persona.title}</span>
          </div>
        </div>
        <button
          type="button"
          aria-label="Đóng bảng quyền"
          onClick={onClose}
          className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-1.5">
        <div className="font-semibold text-emerald-300">Được phép ({allowed.length})</div>
        {allowed.map(({ action, rule }) => (
          <div key={action} className="flex items-start gap-2 rounded border border-emerald-800/50 bg-emerald-950/20 px-2.5 py-1.5">
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
            <div className="min-w-0">
              <div className="text-slate-100">{rule.label}</div>
              <code className="font-mono text-[10px] text-slate-500">{action}</code>
            </div>
          </div>
        ))}
      </div>

      <div className="space-y-1.5">
        <div className="font-semibold text-amber-300">Bị khóa ({locked.length})</div>
        {locked.length === 0 && <div className="text-slate-400">Không có thao tác nào bị khóa với vai trò này.</div>}
        {locked.map(({ action, rule }) => (
          <div key={action} className="flex items-start gap-2 rounded border border-slate-700 bg-slate-950/60 px-2.5 py-1.5">
            <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
            <div className="min-w-0">
              <div className="text-slate-200">{rule.label}</div>
              <div className="text-amber-200/90">{rule.deniedReason}</div>
              <code className="font-mono text-[10px] text-slate-500">{action}</code>
            </div>
          </div>
        ))}
      </div>

      <p className="border-t border-slate-800 pt-2 text-[10px] text-slate-500">
        Nguồn: bảng quyền dùng chung <code className="font-mono">src/shared/permissions.ts</code> — máy chủ kiểm tra cùng bảng
        này và trả 403 ERR_ROLE_FORBIDDEN nếu vượt quyền. Đổi persona ở góc phải để xem bảng quyền thay đổi ngay.
      </p>
    </section>
  );
}
