import type { ComponentType } from 'react';
import { OrganizationSectionMetrics, OrganizationSectionNavigation } from './OrganizationsSectionHeaderPanel';

type SecurityStripTabEntry = {
  tab: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  focus?: string;
};

interface OrganizationsSecuritySectionStripPanelProps {
  activeTab: string;
  tabs: SecurityStripTabEntry[];
  onNavigateToTab: (tab: string, focus?: string) => void;
  organizationSecurityScore: number;
  membersAtRiskCount: number;
  rotationNeededCount: number;
  securityAlertsLast7Days: number;
}

export function OrganizationsSecuritySectionStripPanel({
  activeTab,
  tabs,
  onNavigateToTab,
  organizationSecurityScore,
  membersAtRiskCount,
  rotationNeededCount,
  securityAlertsLast7Days,
}: OrganizationsSecuritySectionStripPanelProps) {
  return (
    <div className="zk-org-section-strip" data-org-tone="amber">
      <OrganizationSectionNavigation
        label="Security sections"
        activeTab={activeTab}
        tabs={tabs}
        onNavigateToTab={onNavigateToTab}
      />
      <OrganizationSectionMetrics label="Organization security summary" metrics={[
        { label: 'Security score', value: `${organizationSecurityScore}%`, score: organizationSecurityScore, art: 'clear', tone: 'mint' },
        { label: 'Members at risk', value: membersAtRiskCount, art: 'risk', tone: membersAtRiskCount > 0 ? 'rose' : 'slate' },
        { label: 'Vaults needing rotation', value: rotationNeededCount, art: 'vault', tone: rotationNeededCount > 0 ? 'amber' : 'slate' },
        { label: 'Activity in 7 days', value: securityAlertsLast7Days, art: 'history', tone: 'blue' },
      ]} />
    </div>
  );
}
