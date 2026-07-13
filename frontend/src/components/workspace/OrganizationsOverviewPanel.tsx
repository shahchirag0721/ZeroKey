import { Activity, Building2, CheckCircle2, Circle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { OrganizationsHeroSection } from '@/components/workspace/OrganizationsHeroSection';
import type { OrganizationRole } from '@/lib/organizationApi';

type OrganizationOverviewOption = {
  id: string;
  name: string;
  role: OrganizationRole;
};

type OrganizationReadinessCheck = {
  id: string;
  label: string;
  done: boolean;
};

interface OrganizationsOverviewPanelProps {
  isOrganizationsLoading: boolean;
  organizations: OrganizationOverviewOption[];
  selectedOrganizationId: string;
  onSelectOrganization: (organizationId: string) => void;
  onRefreshOrganizations: () => void;
  selectedOrganizationName: string;
  securityScore: number;
  readinessProgress: number;
  memberStats: { total: number; active: number };
  vaultStats: { total: number; active: number };
  pendingApprovals: number;
  unresolvedRisks: number;
  organizationNeedsBootstrap: boolean;
  isBootstrappingWorkspace: boolean;
  onBootstrapWorkspace: () => void;
  onQuickInvite?: () => void;
  onCreateVault?: () => void;
  readinessCompletedCount: number;
  readinessChecks: OrganizationReadinessCheck[];
  activeEntryTab: 'dashboard' | 'overview';
  onSelectEntryTab: (tab: 'dashboard' | 'overview') => void;
  onPrefetchEntryTab?: (tab: 'dashboard' | 'overview') => void;
}

export function OrganizationsOverviewPanel({
  isOrganizationsLoading,
  organizations,
  selectedOrganizationId,
  onSelectOrganization,
  onRefreshOrganizations,
  selectedOrganizationName,
  securityScore,
  readinessProgress,
  memberStats,
  vaultStats,
  pendingApprovals,
  unresolvedRisks,
  organizationNeedsBootstrap,
  isBootstrappingWorkspace,
  onBootstrapWorkspace,
  onQuickInvite,
  onCreateVault,
  readinessCompletedCount,
  readinessChecks,
  activeEntryTab,
  onSelectEntryTab,
  onPrefetchEntryTab,
}: OrganizationsOverviewPanelProps) {
  return (
    <section className="rounded-[2rem] border border-white/10 bg-gradient-to-br from-slate-900/85 via-slate-900/70 to-slate-950/60 p-8 shadow-[0_20px_50px_rgba(2,6,23,0.45)] backdrop-blur-3xl">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-3xl font-bold tracking-tight text-white">Organization Workspace</h1>
        <span className="inline-flex items-center rounded-full border border-cyan-500/25 bg-cyan-500/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-cyan-200">
          <Building2 className="mr-2 h-3.5 w-3.5" />
          Live Governance Surface
        </span>
      </div>
      <p className="mt-2 text-sm text-slate-300">Manage members, shared vaults, approvals, audit flows, and policy controls from one place.</p>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <div className="rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-sm text-slate-200">
          {isOrganizationsLoading ? 'Loading organizations...' : `Organizations: ${organizations.length}`}
        </div>
        <select
          value={selectedOrganizationId}
          onChange={(event) => onSelectOrganization(event.target.value)}
          className="h-10 rounded-md border border-white/10 bg-slate-950/50 px-3 text-sm text-slate-200"
        >
          <option value="">Select Organization</option>
          {organizations.map((org) => (
            <option key={org.id} value={org.id}>{org.name} ({org.role})</option>
          ))}
        </select>
        <Button
          type="button"
          variant="outline"
          className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
          onClick={onRefreshOrganizations}
        >
          <RefreshCw className="mr-2 h-4 w-4" />
          Refresh
        </Button>
      </div>

      <div className="mt-4 rounded-xl border border-cyan-500/20 bg-cyan-500/5 p-3">
        <p className="text-xs uppercase tracking-[0.12em] text-cyan-200">Workspace Entry Panels</p>
        <p className="mt-1 text-xs text-slate-300">
          Dashboard = live operations snapshot | Overview = architecture and readiness posture.
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onSelectEntryTab('dashboard')}
            onMouseEnter={() => onPrefetchEntryTab?.('dashboard')}
            onFocus={() => onPrefetchEntryTab?.('dashboard')}
            className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold transition ${
              activeEntryTab === 'dashboard'
                ? 'border-cyan-300/70 bg-cyan-500/20 text-cyan-50'
                : 'border-white/10 bg-slate-900/55 text-slate-200 hover:border-white/25 hover:bg-slate-900/75'
            }`}
          >
            <Building2 className="h-3.5 w-3.5" />
            Dashboard
          </button>
          <button
            type="button"
            onClick={() => onSelectEntryTab('overview')}
            onMouseEnter={() => onPrefetchEntryTab?.('overview')}
            onFocus={() => onPrefetchEntryTab?.('overview')}
            className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold transition ${
              activeEntryTab === 'overview'
                ? 'border-cyan-300/70 bg-cyan-500/20 text-cyan-50'
                : 'border-white/10 bg-slate-900/55 text-slate-200 hover:border-white/25 hover:bg-slate-900/75'
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
            Overview
          </button>
        </div>
      </div>

      <div className="mt-5">
        <OrganizationsHeroSection
          selectedOrganizationName={selectedOrganizationName}
          securityScore={securityScore}
          readinessProgress={readinessProgress}
          memberStats={memberStats}
          vaultStats={vaultStats}
          pendingApprovals={pendingApprovals}
          unresolvedRisks={unresolvedRisks}
          onBootstrapWorkspace={onBootstrapWorkspace}
          onQuickInvite={onQuickInvite}
          onCreateVault={onCreateVault}
          organizationNeedsBootstrap={organizationNeedsBootstrap}
          isBootstrapping={isBootstrappingWorkspace}
        />
      </div>

      <div className="mt-4 rounded-xl border border-white/10 bg-slate-950/35 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm font-semibold text-white">
            Setup Readiness {readinessCompletedCount}/{readinessChecks.length}
          </p>
          {!selectedOrganizationId ? (
            <p className="text-xs text-slate-400">Select an organization first, then run "Populate Selected Org".</p>
          ) : organizationNeedsBootstrap ? (
            <p className="text-xs text-amber-200">Current organization is partial. Click "Populate Selected Org".</p>
          ) : (
            <p className="text-xs text-emerald-200">Organization baseline is ready for daily operations.</p>
          )}
        </div>
        <div className="mt-3 grid gap-2 md:grid-cols-2">
          {readinessChecks.map((check) => (
            <div key={check.id} className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-xs text-slate-200">
              {check.done ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              ) : (
                <Circle className="h-4 w-4 text-slate-500" />
              )}
              <span>{check.label}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
