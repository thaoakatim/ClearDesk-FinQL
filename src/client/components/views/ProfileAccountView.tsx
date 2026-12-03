import { StepGrid, StepPane } from '@client/components/layout/StepLayout';
import { RolePermissionsSection } from '@client/components/profile/RolePermissionsSection';
import { RoleSwitcherCard } from '@client/components/profile/RoleSwitcherCard';
import { SandboxSessionCard } from '@client/components/profile/SandboxSessionCard';
import { StaffIdentityCard } from '@client/components/profile/StaffIdentityCard';
import { SystemHealthCard } from '@client/components/profile/SystemHealthCard';

/**
 * Tab "Tôi" (docs/ui-design-system.md §5): the things to do on the left (who is working, change the role, reset the test
 * data) and the things to read on the right (what the role may do, how the system is doing). From `desk:` the two columns
 * share the screen and each scrolls inside its own frame, so the page itself never scrolls; below it the cards stack in
 * one column and the page scrolls. The bottom clearance comes from AppShell.
 */
export function ProfileAccountView() {
  return (
    <div className="flex flex-col gap-3 py-4 desk:h-full desk:min-h-0">
      <h1 className="sr-only">Tôi: vai trò và phiên thử nghiệm</h1>
      <StepGrid cols="1:1" className="flex-1">
        <StepPane>
          <StaffIdentityCard />
          <RoleSwitcherCard />
          <SandboxSessionCard />
        </StepPane>
        <StepPane>
          <RolePermissionsSection />
          <SystemHealthCard />
        </StepPane>
      </StepGrid>
    </div>
  );
}
