import { ROLE_LABELS } from '@shared/types';
import { Card, Pill } from '@client/components/ui';
import { useWorkspace } from '@client/context/workspace-context';
import { GuidedTourShortcut } from './GuidedTourShortcut';
import { personaInitials } from './persona-info';

/**
 * Who is working: name, job title and the role. A single compact row; the "Hướng dẫn chấm thi" button sits at its end
 * (below the name on a narrow screen). What the role may see is written in the role switcher right below.
 */
export function StaffIdentityCard() {
  const { persona } = useWorkspace();
  const label = ROLE_LABELS[persona.role];

  return (
    <Card as="section" padding="none" aria-label="Danh tính nhân viên" className="p-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
        <div
          aria-hidden="true"
          className="flex size-10 shrink-0 items-center justify-center rounded-squircle bg-momo-gradient text-sm font-bold text-white shadow-card"
        >
          {personaInitials(persona.displayName)}
        </div>
        <div className="min-w-0 flex-1 basis-44">
          <h2 className="type-h2 truncate text-ink">{persona.displayName}</h2>
          <p className="type-caption truncate text-ink-secondary">{persona.title}</p>
        </div>
        <Pill tone={persona.role === 'RISK_OPS_TIER2' ? 'brand' : 'info'} size="md" title={label.badge}>
          {label.title}
        </Pill>
        <GuidedTourShortcut />
      </div>
    </Card>
  );
}
