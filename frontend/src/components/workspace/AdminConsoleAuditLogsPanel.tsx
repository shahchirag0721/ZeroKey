import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  FileBarChart2,
  PlugZap,
  ShieldCheck,
} from 'lucide-react';
import type { OrganizationActivityEvent } from '@/lib/organizationApi';

type AuditInsights = {
  totalEvents: number;
  events24h: number;
  privilegedActions: number;
  highRiskActions: number;
};

interface AdminConsoleAuditLogsPanelProps {
  reportReadinessLabel: string;
  activeIntegrationsCount: number;
  complianceAlerts: number;
  auditInsights: AuditInsights;
  recentAdminEvents: OrganizationActivityEvent[];
  activityEvents: OrganizationActivityEvent[];
  formatDateTime: (value: string) => string;
  toShortTargetLabel: (event: OrganizationActivityEvent) => string;
}

export function AdminConsoleAuditLogsPanel({
  reportReadinessLabel,
  activeIntegrationsCount,
  complianceAlerts,
  auditInsights,
  recentAdminEvents,
  activityEvents,
  formatDateTime,
  toShortTargetLabel,
}: AdminConsoleAuditLogsPanelProps) {
  return (
    <section className="space-y-4">
      <div className="rounded-2xl border border-violet-500/20 bg-gradient-to-br from-violet-500/10 via-sky-500/10 to-card p-5 shadow-glass">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-violet-400/30 bg-violet-500/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-violet-700">
              <Activity className="h-3.5 w-3.5" />
              Audit & Reports
            </div>
            <p className="mt-3 text-2xl font-bold text-foreground">Evidence & Activity Console</p>
            <p className="mt-1 text-sm text-foreground">
              Event traceability, high-risk action visibility, and governance export readiness snapshot.
            </p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="rounded-lg border border-border bg-black/25 px-3 py-2 text-xs text-foreground">
              <span className="inline-flex items-center gap-1">
                <FileBarChart2 className="h-3.5 w-3.5 text-violet-700" />
                Report Readiness:
              </span>{' '}
              <span className="font-semibold text-foreground">{reportReadinessLabel}</span>
            </div>
            <div className="rounded-lg border border-border bg-black/25 px-3 py-2 text-xs text-foreground">
              <span className="inline-flex items-center gap-1">
                <PlugZap className="h-3.5 w-3.5 text-cyan-700" />
                SIEM Connectors:
              </span>{' '}
              <span className="font-semibold text-foreground">{activeIntegrationsCount}</span>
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
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" />
                Privileged Events:
              </span>{' '}
              <span className="font-semibold text-foreground">{auditInsights.privilegedActions}</span>
            </div>
          </div>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-cyan-700">Total Events</p>
            <Activity className="h-4 w-4 text-cyan-700" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground">{auditInsights.totalEvents}</p>
          <p className="text-xs text-cyan-700">Audit stream volume</p>
        </div>
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-emerald-700">Last 24h</p>
            <CheckCircle2 className="h-4 w-4 text-emerald-700" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground">{auditInsights.events24h}</p>
          <p className="text-xs text-emerald-700">Recent operational activity</p>
        </div>
        <div className="rounded-xl border border-violet-500/25 bg-violet-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-violet-700">Admin Events</p>
            <ShieldCheck className="h-4 w-4 text-violet-700" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground">{recentAdminEvents.length}</p>
          <p className="text-xs text-violet-700">Owner/admin action trace</p>
        </div>
        <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-amber-700">Risk Signals</p>
            <AlertTriangle className="h-4 w-4 text-amber-700" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground">{auditInsights.highRiskActions}</p>
          <p className="text-xs text-amber-700">Deny/fail/revoke/delete/offboard patterns</p>
        </div>
        <div className="rounded-xl border border-indigo-500/25 bg-indigo-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-indigo-700">Report Readiness</p>
            <FileBarChart2 className="h-4 w-4 text-indigo-700" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground">{reportReadinessLabel}</p>
          <p className="text-xs text-indigo-700">Evidence export posture</p>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
        <div className="rounded-2xl border border-border bg-background/40 p-4 shadow-glass">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-foreground">Audit Event Timeline</p>
            <Activity className="h-4 w-4 text-muted-foreground" />
          </div>
          {activityEvents.length === 0 ? (
            <div className="mt-4 rounded-xl border border-border bg-black/20 px-4 py-6 text-sm text-muted-foreground">
              No audit events found for selected organization.
            </div>
          ) : (
            <div className="mt-4 space-y-2">
              {activityEvents.slice(0, 40).map((event) => (
                <div key={event.id} className="rounded-xl border border-border bg-black/20 px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-foreground">{event.actionType.replace(/_/g, ' ')}</p>
                    <span className="text-xs text-muted-foreground">{formatDateTime(event.createdAt)}</span>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    actor: {event.actor?.email || 'system'} ({event.actor?.role || 'n/a'}) | {toShortTargetLabel(event)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-3">
          <div className="rounded-xl border border-border bg-background/40 p-4 shadow-glass">
            <p className="text-sm font-semibold text-foreground">Reporting Controls</p>
            <div className="mt-3 space-y-2 text-xs text-muted-foreground">
              <p className="rounded-lg border border-border bg-black/20 px-3 py-2">
                Compliance alerts open: <span className="font-semibold text-foreground">{complianceAlerts}</span>
              </p>
              <p className="rounded-lg border border-border bg-black/20 px-3 py-2">
                SIEM connectors active: <span className="font-semibold text-foreground">{activeIntegrationsCount}</span>
              </p>
              <p className="rounded-lg border border-border bg-black/20 px-3 py-2">
                Admin event sample size: <span className="font-semibold text-foreground">{recentAdminEvents.length}</span>
              </p>
            </div>
          </div>
          <div className="rounded-xl border border-border bg-background/40 p-4 shadow-glass">
            <p className="text-sm font-semibold text-foreground">Audit Focus Checklist</p>
            <div className="mt-3 space-y-2 text-xs text-muted-foreground">
              <p className="rounded-lg border border-border bg-black/20 px-3 py-2">1. High-risk actions (deny/fail/revoke/delete) weekly review karo.</p>
              <p className="rounded-lg border border-border bg-black/20 px-3 py-2">2. Privileged role activity monthly evidence packet me include karo.</p>
              <p className="rounded-lg border border-border bg-black/20 px-3 py-2">3. SIEM export health aur failed deliveries ko continuously monitor karo.</p>
              <p className="rounded-lg border border-border bg-black/20 px-3 py-2">4. Compliance alert trend ko governance meeting me track karo.</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
