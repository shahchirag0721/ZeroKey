import { ZeroKeyMark } from '@/components/ui/ZeroKeyLoader';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { AdminOrganizationSummary } from '@/lib/adminApi';
import type { AdminTabConfig, AdminTabId } from '@/lib/adminConsoleNavigation';
import type { OrganizationSummary } from '@/lib/organizationApi';

interface AdminConsoleShellPanelProps {
  organizations: AdminOrganizationSummary[];
  selectedOrganizationId: string;
  roleLabels: Record<OrganizationSummary['role'], string>;
  isOrganizationsLoading: boolean;
  isDataLoading: boolean;
  onSelectOrganization: (organizationId: string) => void;
  onRefreshOrganizations: () => void;
  onRefreshActiveOrganization: () => void;
  visibleAdminTabs: AdminTabConfig[];
  activeTab: AdminTabId;
  onSelectTab: (tabId: AdminTabId) => void;
}

export function AdminConsoleShellPanel({
  organizations,
  selectedOrganizationId,
  roleLabels,
  isOrganizationsLoading,
  isDataLoading,
  onSelectOrganization,
  onRefreshOrganizations,
  onRefreshActiveOrganization,
  visibleAdminTabs,
  activeTab,
  onSelectTab,
}: AdminConsoleShellPanelProps) {
  return (
    <section className="rounded-2xl border border-border bg-background/40 p-5 shadow-glass backdrop-blur-2xl">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-2xl font-bold text-foreground">Admin Console</p>
          <p className="mt-1 text-sm text-muted-foreground">Delegated admin governance, policy oversight, evidence, and continuity operations.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="rounded-lg border border-border bg-black/20 px-3 py-2 text-xs text-foreground" style={{ minWidth: '9.5rem' }}>
            {isOrganizationsLoading ? 'Loading organizations...' : `Organizations: ${organizations.length}`}
          </div>
          <select
            value={selectedOrganizationId}
            onChange={(event) => onSelectOrganization(event.target.value)}
            className="h-9 rounded-md border border-border bg-card px-3 text-xs text-foreground"
          >
            <option value="">Select Organization</option>
            {organizations.map((org) => (
              <option key={org.id} value={org.id}>{org.name} ({roleLabels[org.role]})</option>
            ))}
          </select>
          <Button
            type="button"
            variant="outline"
            className="h-9 border-border bg-card px-3 text-xs text-foreground hover:bg-card"
            onClick={onRefreshOrganizations}
            disabled={isOrganizationsLoading}
          >
            {isOrganizationsLoading ? <ZeroKeyMark  className="mr-1.5 h-3.5 w-3.5" /> : <RefreshCw  className="mr-1.5 h-3.5 w-3.5" />}
            Refresh
          </Button>
          <Button
            type="button"
            className="h-9 bg-cyan-500 px-3 text-xs text-black hover:bg-cyan-400"
            onClick={onRefreshActiveOrganization}
            disabled={!selectedOrganizationId || isDataLoading}
          >
            {isDataLoading ? <ZeroKeyMark  className="mr-1.5 h-3.5 w-3.5" /> : <RefreshCw  className="mr-1.5 h-3.5 w-3.5" />}
            Refresh Active
          </Button>
        </div>
      </div>

      {visibleAdminTabs.length > 0 ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {visibleAdminTabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectTab(tab.id)}
                className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                  isActive
                    ? 'border-cyan-300/70 bg-cyan-500/20 text-cyan-50'
                    : 'border-border bg-card text-foreground hover:border-border hover:bg-card'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
