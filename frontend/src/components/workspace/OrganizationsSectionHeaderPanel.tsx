import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';

type OrganizationsHeaderOption = {
  id: string;
  name: string;
  role: string;
};

interface OrganizationsSectionHeaderPanelProps {
  sectionLabel: string;
  sectionPillClass: string;
  sectionTitle: string;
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
}

export function OrganizationsSectionHeaderPanel({
  sectionLabel,
  sectionPillClass,
  sectionTitle,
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
}: OrganizationsSectionHeaderPanelProps) {
  return (
    <div className="mb-5 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className={`inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold tracking-[0.12em] uppercase ${sectionPillClass}`}>
            {sectionLabel}
          </div>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-white">{sectionTitle}</h2>
          <p className="mt-1 text-sm text-slate-300">{sectionSummary}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-xs text-slate-200">
            {isOrganizationsLoading ? 'Loading organizations...' : `Organizations: ${organizationCount}`}
          </div>
          <Button
            type="button"
            variant="outline"
            className={`h-9 px-3 text-xs ${
              incomingInvitesCount > 0
                ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-100 hover:bg-cyan-500/25'
                : 'border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900'
            }`}
            onClick={onOpenInviteRevoke}
          >
            Incoming Invites: {incomingInvitesCount}
          </Button>
          {canOpenAdminConsole ? (
            <Button
              type="button"
              variant="outline"
              className="h-9 border-indigo-400/35 bg-indigo-500/10 px-3 text-xs text-indigo-100 hover:bg-indigo-500/20"
              onClick={onOpenAdminConsole}
            >
              {adminConsoleLinkLabel}
            </Button>
          ) : null}
          <select
            value={selectedOrganizationId}
            onChange={(event) => onSelectOrganizationId(event.target.value)}
            className="h-9 rounded-md border border-white/10 bg-slate-950/60 px-3 text-xs text-slate-200"
          >
            <option value="">Select Organization</option>
            {organizations.map((org) => (
              <option key={org.id} value={org.id}>{org.name} ({org.role})</option>
            ))}
          </select>
          <Button
            type="button"
            variant="outline"
            className="h-9 border-white/10 bg-slate-900/60 px-3 text-xs text-slate-200 hover:bg-slate-900"
            onClick={onRefreshOrganizations}
          >
            <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
            Refresh
          </Button>
        </div>
      </div>
    </div>
  );
}
