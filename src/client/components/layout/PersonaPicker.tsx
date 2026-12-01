import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, UserRound } from 'lucide-react';
import { STAFF_PERSONAS } from '@shared/personas';
import { useWorkspace } from '@client/context/workspace-context';
import { RoleBadge } from '@client/components/common/RoleBadge';

/** Persona selector (F11): name + role badge + title, one persona per tab (sessionStorage). */
export function PersonaPicker() {
  const { persona, switchPersona } = useWorkspace();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && event.target instanceof Node && !rootRef.current.contains(event.target)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Người thao tác: ${persona.displayName}. Bấm để đổi persona`}
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-left hover:border-slate-500"
      >
        <UserRound className="h-4 w-4 shrink-0 text-emerald-400" />
        <span className="min-w-0">
          <span className="block text-xs font-semibold text-white">{persona.displayName}</span>
          <span className="block max-w-[180px] truncate text-[10px] text-slate-400">{persona.title}</span>
        </span>
        <RoleBadge role={persona.role} />
        <ChevronDown className={`h-3.5 w-3.5 text-slate-400 transition ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Chọn persona nhân viên demo"
          className="absolute right-0 z-50 mt-1 w-80 rounded-lg border border-slate-700 bg-slate-900 p-1 shadow-2xl"
        >
          {STAFF_PERSONAS.map((p) => {
            const selected = p.id === persona.id;
            return (
              <button
                key={p.id}
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => {
                  switchPersona(p.id);
                  setOpen(false);
                }}
                className={`flex w-full items-start gap-2 rounded-md px-2.5 py-2 text-left transition ${
                  selected ? 'bg-pink-950/40' : 'hover:bg-slate-800'
                }`}
              >
                <span className="mt-0.5 w-3.5 shrink-0">{selected && <Check className="h-3.5 w-3.5 text-pink-300" />}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-semibold text-white">{p.displayName}</span>
                    <RoleBadge role={p.role} withScope />
                  </span>
                  <span className="block text-[11px] text-slate-400">{p.title}</span>
                  <span className="block font-mono text-[10px] text-slate-500">{p.id}</span>
                </span>
              </button>
            );
          })}
          <div className="border-t border-slate-800 px-2.5 py-1.5 text-[10px] text-slate-500">
            Persona lưu riêng cho từng tab và gửi kèm mọi yêu cầu (X-Actor-Persona). Đổi persona khi đang mở run sẽ được ghi
            ROLE_SWITCHED vào Audit.
          </div>
        </div>
      )}
    </div>
  );
}
