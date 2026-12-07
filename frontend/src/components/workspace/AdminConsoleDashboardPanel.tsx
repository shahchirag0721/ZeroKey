import {
  Activity,
  AlertTriangle,
  Building2,
  CheckCircle2,
  CircleCheckBig,
  FileBarChart2,
  Layers3,
  PlugZap,
  ShieldCheck,
  UserCog,
  Users,
} from 'lucide-react';
import type {
  OrganizationActivityEvent,
  OrganizationIdentitySettings,
  OrganizationPolicyState,
  OrganizationSummary,
} from '@/lib/organizationApi';

interface AdminConsoleDashboardPanelProps {
  selectedOrganizationName: string;
  selectedOrganizationRole: OrganizationSummary['role'];
  roleLabel: string;
  adminSecurityLevel: number;
  adminSecurityLevelLabel: string;
  complianceAlerts: number;
  activeIntegrationsCount: number;
  activeDelegatedPersonaLabelText: string;
  totalMembers: number;
  pendingInvites: number;
  privilegedMembers: number;
  groupsCount: number;
  policies: Pick<OrganizationPolicyState, 'requireMfa' | 'requireAdminPasskey' | 'requireStepUpForExport'>;
  identity: Pick<OrganizationIdentitySettings, 'ssoEnabled' | 'ssoProtocol' | 'scimEnabled' | 'provisioningFailures'>;
  activeContinuityPackages: number;
  breakGlassAccountsCount: number;
  recentAdminEvents: OrganizationActivityEvent[];
  formatDateTime: (value: string) => string;
  toShortTargetLabel: (event: OrganizationActivityEvent) => string;
}

export function AdminConsoleDashboardPanel({
  selectedOrganizationName,
  selectedOrganizationRole,
  roleLabel,
  adminSecurityLevel,
  adminSecurityLevelLabel,
  complianceAlerts,
  activeIntegrationsCount,
  activeDelegatedPersonaLabelText,
  totalMembers,
  pendingInvites,
  privilegedMembers,
  groupsCount,
  policies,
  identity,
  activeContinuityPackages,
  breakGlassAccountsCount,
  recentAdminEvents,
  formatDateTime,
  toShortTargetLabel,
}: AdminConsoleDashboardPanelProps) {
  return (
    <section className="space-y-4">
      <div className="rounded-2xl border border-cyan-500/25 bg-gradient-to-br from-cyan-500/10 via-blue-500/10 to-card p-5 shadow-glass">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-cyan-400/30 bg-cyan-500/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-cyan-700">
              <Building2 className="h-3.5 w-3.5" />
              Control Plane Snapshot
            </div>
            <p className="mt-3 text-2xl font-bold text-foreground">{selectedOrganizationName}</p>
            <p className="mt-1 text-sm text-foreground">
              Governance, identity lifecycle, evidence readiness, and continuity posture ek hi admin surface me summarized hai.
            </p>
            {selectedOrganizationRole === 'manager' ? (
              <p className="mt-2 text-xs text-cyan-700">
                Delegated admin scope active. Governance and review tabs are available, while owner-only billing controls stay locked.
              </p>
            ) : null}
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="rounded-lg border border-border bg-black/25 px-3 py-2 text-xs text-foreground">
              <span className="inline-flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5 text-violet-700" />
                Role:
              </span>{' '}
              <span className="font-semibold text-foreground">{roleLabel}</span>
            </div>
            <div className="rounded-lg border border-border bg-black/25 px-3 py-2 text-xs text-foreground">
              <span className="inline-flex items-center gap-1">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
                Security Level:
              </span>{' '}
              <span className="font-semibold text-foreground">L{adminSecurityLevel}</span>
            </div>
            <div className="rounded-lg border border-border bg-black/25 px-3 py-2 text-xs text-foreground">
              <span className="inline-flex items-center gap-1">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-700" />
                Compliance Alerts:
              </span>{' '}
              <span className="font-semibold text-foreground">{complianceAlerts}</span>
            </div>
            <div className="rounded-lg border border-border bg-black/25 px-3 py-2 text-xs text-foreground">
              <span className="inline-flex items-center gap-1">
                <PlugZap className="h-3.5 w-3.5 text-cyan-700" />
                Active Integrations:
              </span>{' '}
              <span className="font-semibold text-foreground">{activeIntegrationsCount}</span>
            </div>
            <div className="rounded-lg border border-border bg-black/25 px-3 py-2 text-xs text-foreground sm:col-span-2">
              <span className="inline-flex items-center gap-1">
                <UserCog className="h-3.5 w-3.5 text-cyan-700" />
                Delegated Personas:
              </span>{' '}
              <span className="font-semibold text-foreground">{activeDelegatedPersonaLabelText}</span>
            </div>
          </div>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs uppercase tracking-[0.14em] text-cyan-700">Members</p>
            <div className="rounded-md border border-cyan-300/40 bg-cyan-400/15 p-1.5">
              <Users className="h-4 w-4 text-cyan-700" />
            </div>
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground">{totalMembers}</p>
          <p className="text-xs text-cyan-700">Pending invites: {pendingInvites}</p>
        </div>
        <div className="rounded-xl border border-violet-500/25 bg-violet-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs uppercase tracking-[0.14em] text-violet-700">Privileged Users</p>
            <div className="rounded-md border border-violet-300/40 bg-violet-400/15 p-1.5">
              <ShieldCheck className="h-4 w-4 text-violet-700" />
            </div>
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground">{privilegedMembers}</p>
          <p className="text-xs text-violet-700">Owner + Admin + Manager</p>
        </div>
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs uppercase tracking-[0.14em] text-emerald-700">Groups</p>
            <div className="rounded-md border border-emerald-300/40 bg-emerald-400/15 p-1.5">
              <Layers3 className="h-4 w-4 text-emerald-700" />
            </div>
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground">{groupsCount}</p>
          <p className="text-xs text-emerald-700">Assignment scale layer</p>
        </div>
        <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs uppercase tracking-[0.14em] text-amber-700">Compliance Alerts</p>
            <div className="rounded-md border border-amber-300/40 bg-amber-400/15 p-1.5">
              <AlertTriangle className="h-4 w-4 text-amber-700" />
            </div>
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground">{complianceAlerts}</p>
          <p className="text-xs text-amber-700">Policy + identity posture gaps</p>
        </div>
        <div className="rounded-xl border border-sky-500/25 bg-sky-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs uppercase tracking-[0.14em] text-sky-700">Admin Security Level</p>
            <div className="rounded-md border border-sky-300/40 bg-sky-400/15 p-1.5">
              <CheckCircle2 className="h-4 w-4 text-sky-700" />
            </div>
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground">L{adminSecurityLevel}</p>
          <p className="text-xs text-sky-700">{adminSecurityLevelLabel}</p>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs uppercase tracking-[0.14em] text-emerald-700">Policy Health</p>
            <CircleCheckBig className="h-4 w-4 text-emerald-700" />
          </div>
          <p className="mt-2 text-sm font-semibold text-foreground">
            {policies.requireMfa && policies.requireAdminPasskey && policies.requireStepUpForExport ? 'Hardened' : 'Needs hardening'}
          </p>
          <p className="mt-1 text-xs text-emerald-700">
            MFA {policies.requireMfa ? 'on' : 'off'} | Admin passkey {policies.requireAdminPasskey ? 'on' : 'off'}.
          </p>
        </div>
        <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs uppercase tracking-[0.14em] text-cyan-700">Identity Health</p>
            <UserCog className="h-4 w-4 text-cyan-700" />
          </div>
          <p className="mt-2 text-sm font-semibold text-foreground">
            {identity.ssoEnabled && identity.scimEnabled ? 'SSO + SCIM ready' : 'Setup pending'}
          </p>
          <p className="mt-1 text-xs text-cyan-700">
            SSO {identity.ssoEnabled ? 'enabled' : 'disabled'} | SCIM {identity.scimEnabled ? 'enabled' : 'disabled'}.
          </p>
        </div>
        <div className="rounded-xl border border-violet-500/30 bg-violet-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs uppercase tracking-[0.14em] text-violet-700">Evidence Readiness</p>
            <FileBarChart2 className="h-4 w-4 text-violet-700" />
          </div>
          <p className="mt-2 text-sm font-semibold text-foreground">
            {recentAdminEvents.length > 0 ? 'Active event stream' : 'Low activity'}
          </p>
          <p className="mt-1 text-xs text-violet-700">
            Latest audit activity is visible and export-ready for governance review.
          </p>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
        <div className="rounded-2xl border border-border bg-background/40 p-4 shadow-glass">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-foreground">Recent Admin Events</p>
            <Activity className="h-4 w-4 text-muted-foreground" />
          </div>
          {recentAdminEvents.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">No admin activity captured for current organization.</p>
          ) : (
            <div className="mt-3 space-y-2">
              {recentAdminEvents.map((event) => (
                <div key={event.id} className="rounded-lg border border-border bg-black/20 px-3 py-2">
                  <p className="text-sm font-semibold text-foreground">{event.actionType.replace(/_/g, ' ')}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {event.actor?.email || 'system'} | {toShortTargetLabel(event)} | {formatDateTime(event.createdAt)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-3">
          <div className="rounded-xl border border-border bg-background/40 p-4 shadow-glass">
            <p className="text-sm font-semibold text-foreground">Operational Priorities</p>
            <div className="mt-3 space-y-2 text-xs text-muted-foreground">
              <p className="rounded-lg border border-border bg-black/20 px-3 py-2">
                1. Policy hardening: MFA + admin passkey + step-up export ko enforce rakho.
              </p>
              <p className="rounded-lg border border-border bg-black/20 px-3 py-2">
                2. Identity readiness: SSO and SCIM dono green state me maintain karo.
              </p>
              <p className="rounded-lg border border-border bg-black/20 px-3 py-2">
                3. Recovery posture: active continuity package + break-glass coverage verify karo.
              </p>
              <p className="rounded-lg border border-border bg-black/20 px-3 py-2">
                4. Monitoring: SIEM connectors and failed delivery count regularly review karo.
              </p>
            </div>
          </div>
          <div className="rounded-xl border border-border bg-background/40 p-4 shadow-glass">
            <p className="text-sm font-semibold text-foreground">Identity & Continuity Snapshot</p>
            <div className="mt-3 grid gap-2 text-xs text-muted-foreground">
              <div className="rounded-lg border border-border bg-black/20 px-3 py-2">SSO: {identity.ssoEnabled ? `enabled (${identity.ssoProtocol.toUpperCase()})` : 'disabled'}</div>
              <div className="rounded-lg border border-border bg-black/20 px-3 py-2">SCIM: {identity.scimEnabled ? 'enabled' : 'disabled'}</div>
              <div className="rounded-lg border border-border bg-black/20 px-3 py-2">Provisioning failures: {identity.provisioningFailures}</div>
              <div className="rounded-lg border border-border bg-black/20 px-3 py-2">Active continuity packages: {activeContinuityPackages}</div>
              <div className="rounded-lg border border-border bg-black/20 px-3 py-2">Break-glass accounts: {breakGlassAccountsCount}</div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
