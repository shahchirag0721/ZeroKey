import type { ComponentType, ReactNode } from 'react';
import { Mail, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import SyncIndicator from '@/components/ui/SyncIndicator';
import ProductPictogram, { type ProductPictogramKind } from './ProductPictogram';
import { OrganizationPageIntro } from './OrganizationPageIntro';
import '@/styles/organization-section-headers.css';

type OrganizationsHeaderOption = {
  id: string;
  name: string;
  role: string;
};

interface OrganizationsSectionHeaderPanelProps {
  sectionLabel: string;
  pageLabel: string;
  sectionTitle: string;
  sectionAccent: string;
  sectionSummary: string;
  isOrganizationsLoading: boolean;
  organizationCount: number;
  incomingInvitesCount: number;
  onOpenInviteRevoke: () => void;
  canOpenAdminConsole: boolean;
  onOpenAdminConsole: () => void;
  adminConsoleLinkLabel: string;
  selectedOrganizationId: string;
  organizations: OrganizationsHeaderOption[];
  onSelectOrganizationId: (organizationId: string) => void;
  onRefreshOrganizations: () => void;
  selectorRef?: (select: HTMLSelectElement | null) => void;
}

const sectionTones = {
  Access: 'violet',
  Vaults: 'mint',
  Security: 'amber',
  'Identity & Lifecycle': 'blue',
  Settings: 'slate',
} as const;

export function OrganizationsSectionHeaderPanel({
  sectionLabel,
  pageLabel,
  sectionTitle,
  sectionAccent,
  sectionSummary,
  isOrganizationsLoading,
  organizationCount,
  incomingInvitesCount,
  onOpenInviteRevoke,
  canOpenAdminConsole,
  onOpenAdminConsole,
  adminConsoleLinkLabel,
  selectedOrganizationId,
  organizations,
  onSelectOrganizationId,
  onRefreshOrganizations,
  selectorRef,
}: OrganizationsSectionHeaderPanelProps) {
  const tone = sectionTones[sectionLabel as keyof typeof sectionTones] ?? 'blue';

  return (
    <header className="zk-org-section-heading">
      <OrganizationPageIntro label={pageLabel} title={sectionTitle} accent={sectionAccent} description={sectionSummary} tone={tone} />

      <div className="zk-org-heading-toolbar">
        <label className="zk-org-heading-locator">
          <span>
            Organization
            <span className="zk-org-heading-count" aria-live="polite">
              {isOrganizationsLoading ? 'Loading…' : `${organizationCount.toLocaleString()} available`}
            </span>
          </span>
          <select
            ref={selectorRef}
            value={selectedOrganizationId}
            onChange={(event) => onSelectOrganizationId(event.target.value)}
            aria-label="Organization"
          >
            <option value="" disabled>Select organization</option>
            {organizations.map((org) => (
              <option key={org.id} value={org.id}>{org.name} ({org.role})</option>
            ))}
          </select>
        </label>
        <div className="zk-org-heading-actions">
          <Button
            type="button"
            variant="outline"
            className="zk-org-section-action"
            data-highlight={incomingInvitesCount > 0}
            aria-label={`Incoming invites: ${incomingInvitesCount.toLocaleString()}`}
            onClick={onOpenInviteRevoke}
          >
            <Mail aria-hidden="true" />
            Incoming invites
            <span className="zk-org-heading-action-count" aria-hidden="true">{incomingInvitesCount.toLocaleString()}</span>
          </Button>
          {canOpenAdminConsole ? (
            <Button
              type="button"
              variant="outline"
              className="zk-org-section-action"
              onClick={onOpenAdminConsole}
            >
              <ShieldCheck aria-hidden="true" />
              {adminConsoleLinkLabel}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            className="zk-org-section-action"
            disabled={isOrganizationsLoading}
            onClick={onRefreshOrganizations}
          >
            <SyncIndicator busy={isOrganizationsLoading} />
            {isOrganizationsLoading ? 'Refreshing…' : 'Refresh'}
          </Button>
        </div>
      </div>
    </header>
  );
}

interface OrganizationSectionNavigationProps {
  label: string;
  activeTab: string;
  tabs: { tab: string; label: string; icon: ComponentType<{ className?: string }>; focus?: string }[];
  onNavigateToTab: (tab: string, focus?: string) => void;
  onPrefetchTab?: (tab: string) => void;
  children?: ReactNode;
}

export function OrganizationSectionNavigation({
  label,
  activeTab,
  tabs,
  onNavigateToTab,
  onPrefetchTab,
  children,
}: OrganizationSectionNavigationProps) {
  return (
    <div className="zk-org-section-nav">
      <nav aria-label={label}>
        {tabs.map(({ tab, label: tabLabel, icon: Icon, focus }) => (
          <button
            key={tab}
            type="button"
            aria-current={tab === activeTab ? 'page' : undefined}
            onClick={() => onNavigateToTab(tab, focus)}
            onMouseEnter={onPrefetchTab ? () => onPrefetchTab(tab) : undefined}
            onFocus={onPrefetchTab ? () => onPrefetchTab(tab) : undefined}
          >
            <Icon className="zk-org-nav-icon" />
            {tabLabel}
          </button>
        ))}
      </nav>
      {children}
    </div>
  );
}

interface OrganizationSectionMetric {
  label: string;
  value: number | string;
  art: ProductPictogramKind;
  tone: 'blue' | 'mint' | 'amber' | 'rose' | 'slate';
  score?: number;
}

export function OrganizationSectionMetrics({ label, metrics }: { label: string; metrics: OrganizationSectionMetric[] }) {
  return (
    <dl className="zk-org-section-metrics" aria-label={label}>
      {metrics.map((metric) => (
        <div className="zk-org-section-metric" data-org-tone={metric.tone} key={metric.label}>
          <dt>
            <ProductPictogram kind={metric.art} className="zk-pictogram-compact" />
            {metric.label}
          </dt>
          <dd data-text={typeof metric.value === 'string' && metric.score === undefined}>
            <span>{typeof metric.value === 'number' ? metric.value.toLocaleString() : metric.value}</span>
            {metric.score !== undefined ? (
              <meter min={0} max={100} value={metric.score} aria-label={metric.label} />
            ) : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}
