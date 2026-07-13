import type { ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { OrganizationActivityEvent } from '@/lib/organizationApi';

type DashboardTabTarget = 'shared-vaults' | 'members' | 'groups' | 'policies' | 'audit-logs' | 'offboarding';

interface OrganizationsDashboardPanelProps {
  memberStats: {
    total: number;
    active: number;
  };
  vaultCount: number;
  archivedVaultCount: number;
  organizationSecurityScore: number;
  unresolvedRiskCount: number;
  pendingApprovalsCount: number;
  privilegedMembersCount: number;
  staleMembersCount: number;
  organizationSystemMap: ReactNode;
  onRefreshActivity: () => void;
  isActivityLoading: boolean;
  activityEvents: OrganizationActivityEvent[];
  formatDateTime: (value: string | null) => string;
  onNavigateToTab: (tab: DashboardTabTarget) => void;
  securityRecommendations: string[];
  newOrgName: string;
  onNewOrgNameChange: (value: string) => void;
  newOrgSlug: string;
  onNewOrgSlugChange: (value: string) => void;
  onCreateOrganization: () => void;
  isCreatingOrg: boolean;
}

export function OrganizationsDashboardPanel({
  memberStats,
  vaultCount,
  archivedVaultCount,
  organizationSecurityScore,
  unresolvedRiskCount,
  pendingApprovalsCount,
  privilegedMembersCount,
  staleMembersCount,
  organizationSystemMap,
  onRefreshActivity,
  isActivityLoading,
  activityEvents,
  formatDateTime,
  onNavigateToTab,
  securityRecommendations,
  newOrgName,
  onNewOrgNameChange,
  newOrgSlug,
  onNewOrgSlugChange,
  onCreateOrganization,
  isCreatingOrg,
}: OrganizationsDashboardPanelProps) {
  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/10 p-4">
          <p className="text-xs uppercase tracking-[0.14em] text-cyan-200">Total Members</p>
          <p className="mt-2 text-2xl font-bold text-white">{memberStats.total}</p>
          <p className="text-xs text-cyan-100/80">Active: {memberStats.active}</p>
        </div>
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-4">
          <p className="text-xs uppercase tracking-[0.14em] text-emerald-200">Shared Vaults</p>
          <p className="mt-2 text-2xl font-bold text-white">{vaultCount}</p>
          <p className="text-xs text-emerald-100/80">Archived: {archivedVaultCount}</p>
        </div>
        <div className="rounded-xl border border-violet-500/25 bg-violet-500/10 p-4">
          <p className="text-xs uppercase tracking-[0.14em] text-violet-200">Security Score</p>
          <p className="mt-2 text-2xl font-bold text-white">{organizationSecurityScore}%</p>
          <p className="text-xs text-violet-100/80">Unresolved risks: {unresolvedRiskCount}</p>
        </div>
        <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-4">
          <p className="text-xs uppercase tracking-[0.14em] text-amber-200">Pending Approvals</p>
          <p className="mt-2 text-2xl font-bold text-white">{pendingApprovalsCount}</p>
          <p className="text-xs text-amber-100/80">Grant queue and role-sensitive actions</p>
        </div>
        <div className="rounded-xl border border-rose-500/25 bg-rose-500/10 p-4">
          <p className="text-xs uppercase tracking-[0.14em] text-rose-200">Privileged Users</p>
          <p className="mt-2 text-2xl font-bold text-white">{privilegedMembersCount}</p>
          <p className="text-xs text-rose-100/80">Owners/Admins currently active</p>
        </div>
        <div className="rounded-xl border border-blue-500/25 bg-blue-500/10 p-4">
          <p className="text-xs uppercase tracking-[0.14em] text-blue-200">Offboarding Required</p>
          <p className="mt-2 text-2xl font-bold text-white">{staleMembersCount}</p>
          <p className="text-xs text-blue-100/80">Members inactive for 30+ days</p>
        </div>
      </div>

      {organizationSystemMap}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,0.9fr)]">
        <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-slate-950/75 to-slate-900/45 p-4 shadow-[0_12px_30px_rgba(2,6,23,0.24)]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-white">Recent Activity (Last 24h Focus)</p>
            <Button
              type="button"
              variant="outline"
              className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
              onClick={onRefreshActivity}
              disabled={isActivityLoading}
            >
              {isActivityLoading ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
              Refresh
            </Button>
          </div>
          {activityEvents.length === 0 ? (
            <p className="mt-3 text-sm text-slate-400">No organization activity captured yet.</p>
          ) : (
            <div className="mt-3 space-y-2">
              {activityEvents.slice(0, 8).map((event) => (
                <div key={event.id} className="rounded-lg border border-white/10 bg-black/20 px-3 py-2">
                  <p className="text-sm font-semibold text-white">{event.actionType}</p>
                  <p className="mt-1 text-xs text-slate-400">
                    actor: {event.actor?.email || 'system'} | target: {event.targetType || 'n/a'} | {formatDateTime(event.createdAt)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-3">
          <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-slate-950/75 to-slate-900/45 p-4 shadow-[0_12px_30px_rgba(2,6,23,0.24)]">
            <p className="text-sm font-semibold text-white">Quick Actions</p>
            <div className="mt-3 grid gap-2">
              <Button type="button" className="bg-cyan-500 text-black hover:bg-cyan-400" onClick={() => onNavigateToTab('shared-vaults')}>Create Vault</Button>
              <Button type="button" variant="outline" className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900" onClick={() => onNavigateToTab('members')}>Invite Member</Button>
              <Button type="button" variant="outline" className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900" onClick={() => onNavigateToTab('groups')}>Create Group</Button>
              <Button type="button" variant="outline" className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900" onClick={() => onNavigateToTab('policies')}>Enforce MFA</Button>
              <Button type="button" variant="outline" className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900" onClick={() => onNavigateToTab('audit-logs')}>Open Audit Logs</Button>
              <Button type="button" variant="outline" className="border-rose-500/40 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20" onClick={() => onNavigateToTab('offboarding')}>Start Offboarding</Button>
            </div>
          </div>
          <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-4">
            <p className="text-sm font-semibold text-amber-100">Recommended Actions</p>
            <ul className="mt-3 space-y-2 text-xs text-amber-100/90">
              {securityRecommendations.map((point) => (
                <li key={point} className="rounded-lg border border-amber-500/20 bg-black/20 px-3 py-2">{point}</li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-4">
        <Input value={newOrgName} onChange={(event) => onNewOrgNameChange(event.target.value)} placeholder="Organization name" className="bg-slate-950/50 border-white/10" />
        <Input value={newOrgSlug} onChange={(event) => onNewOrgSlugChange(event.target.value)} placeholder="Slug (optional)" className="bg-slate-950/50 border-white/10" />
        <Button type="button" className="bg-cyan-500 text-black hover:bg-cyan-400" onClick={onCreateOrganization} disabled={isCreatingOrg}>
          {isCreatingOrg ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
          Create Organization
        </Button>
      </div>
    </div>
  );
}
