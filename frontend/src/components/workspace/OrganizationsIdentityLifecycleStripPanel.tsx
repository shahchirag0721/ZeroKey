import type { ComponentType } from 'react';
import { Link2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { OrganizationSectionMetrics, OrganizationSectionNavigation } from './OrganizationsSectionHeaderPanel';

type IdentityLifecycleStripTabEntry = {
  tab: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  focus?: string;
};

interface OrganizationsIdentityLifecycleStripPanelProps {
  activeTab: string;
  tabs: IdentityLifecycleStripTabEntry[];
  onNavigateToTab: (tab: string, focus?: string) => void;
  onCopyCurrentViewLink: () => void;
  ssoEnabled: boolean;
  scimEnabled: boolean;
  activeSessionsCount: number;
  activeContinuityCount: number;
}

export function OrganizationsIdentityLifecycleStripPanel({
  activeTab,
  tabs,
  onNavigateToTab,
  onCopyCurrentViewLink,
  ssoEnabled,
  scimEnabled,
  activeSessionsCount,
  activeContinuityCount,
}: OrganizationsIdentityLifecycleStripPanelProps) {
  return (
    <div className="zk-org-section-strip" data-org-tone="blue">
      <OrganizationSectionNavigation
        label="Identity and lifecycle sections"
        activeTab={activeTab}
        tabs={tabs}
        onNavigateToTab={onNavigateToTab}
      >
        <Button type="button" variant="outline" className="zk-org-section-action" onClick={onCopyCurrentViewLink}>
          <Link2 aria-hidden="true" />
          Copy view link
        </Button>
      </OrganizationSectionNavigation>
      <OrganizationSectionMetrics label="Identity and lifecycle summary" metrics={[
        { label: 'Single sign-on', value: ssoEnabled ? 'Enabled' : 'Not configured', art: 'passkey', tone: ssoEnabled ? 'mint' : 'slate' },
        { label: 'SCIM provisioning', value: scimEnabled ? 'Enabled' : 'Not configured', art: 'autofill', tone: scimEnabled ? 'mint' : 'slate' },
        { label: 'Active sessions', value: activeSessionsCount, art: 'session', tone: 'blue' },
        { label: 'Active continuity packages', value: activeContinuityCount, art: 'backup', tone: 'slate' },
      ]} />
    </div>
  );
}
