import { useRef, type KeyboardEvent } from 'react';
import { Check } from 'lucide-react';
import { STAFF_PERSONAS } from '@shared/personas';
import { ROLE_LABELS } from '@shared/types';
import { Card, Pill } from '@client/components/ui';
import { useWorkspace } from '@client/context/workspace-context';
import { cx } from '@client/lib/cx';
import { personaInitials, ROLE_MASK_EXPLANATION, STAFF_ROLES } from './persona-info';

/**
 * Role switcher (docs/ui-design-system.md §5 Tab 3). Persona switching is the workspace `switchPersona(personaId)`: it
 * stores the persona for this tab and sends the `actor-switch` audit request for the open run (never blocking the
 * switch). On screen a persona is a staff member and a role is "HTKH tuyến dưới" or "Risk Ops Hội sở"; no code is shown.
 */
export function RoleSwitcherCard() {
  const { persona, switchPersona } = useWorkspace();
  const radioRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const count = STAFF_PERSONAS.length;
    let next = index;
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') next = (index + 1) % count;
    else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') next = (index - 1 + count) % count;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = count - 1;
    else return;
    event.preventDefault();
    radioRefs.current[next]?.focus();
    switchPersona(STAFF_PERSONAS[next].id);
  };

  return (
    <Card as="section" aria-labelledby="profile-role-title" padding="none" className="space-y-2.5 p-3.5">
      <div>
        <h2 id="profile-role-title" className="type-h2 text-ink">
          Đổi vai trò
        </h2>
        <p className="type-caption mt-0.5 text-ink-muted">
          Mỗi tab nhớ nhân viên đang thao tác riêng. Đổi vai trò khi đang mở một ticket sẽ được ghi vào Audit log.
        </p>
      </div>

      <div role="radiogroup" aria-label="Chọn nhân viên thao tác" className="space-y-2.5">
        {STAFF_ROLES.map((role) => (
          <div key={role} role="group" aria-label={ROLE_LABELS[role].title} className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13px] font-semibold text-ink">{ROLE_LABELS[role].title}</span>
              <Pill tone={role === 'RISK_OPS_TIER2' ? 'brand' : 'info'}>{ROLE_LABELS[role].badge}</Pill>
            </div>
            <p className="type-caption text-ink-secondary">{ROLE_MASK_EXPLANATION[role]}</p>

            <div className="grid gap-2 sm:grid-cols-2">
              {STAFF_PERSONAS.map((p, index) => {
                if (p.role !== role) return null;
                const selected = p.id === persona.id;
                return (
                  <button
                    key={p.id}
                    ref={(el) => {
                      radioRefs.current[index] = el;
                    }}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    tabIndex={selected ? 0 : -1}
                    aria-label={`${p.displayName}, ${p.title}${selected ? ', đang chọn' : ''}`}
                    onClick={() => switchPersona(p.id)}
                    onKeyDown={(event) => onKeyDown(event, index)}
                    className={cx(
                      'transition-momo flex min-h-11 w-full items-center gap-2.5 rounded-tile border-[1.5px] px-2.5 py-1.5 text-left',
                      'focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-momo-pink-minus1',
                      selected
                        ? 'border-momo-pink-plus2 bg-momo-pink-minus2'
                        : 'border-line bg-surface hover:border-momo-pink-minus1 hover:bg-subtle',
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cx(
                        'flex size-8 shrink-0 items-center justify-center rounded-squircle text-xs font-bold',
                        selected ? 'bg-momo-pink-plus2 text-white' : 'bg-canvas text-ink-secondary',
                      )}
                    >
                      {personaInitials(p.displayName)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-semibold text-ink">{p.displayName}</span>
                      <span className="block text-xs leading-snug text-ink-secondary">{p.title}</span>
                    </span>
                    {selected && <Check aria-hidden="true" className="size-4 shrink-0 text-momo-pink-plus2" />}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}
