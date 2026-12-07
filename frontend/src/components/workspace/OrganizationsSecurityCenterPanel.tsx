import { Button } from '@/components/ui/button';

interface OrganizationsSecurityCenterPanelProps {
  activeFocus: string;
  securityFocusLabel: string | null;
  staleMembersCount: number;
  inactiveMembersCount: number;
  lastOffboardVaultCount: number;
  isPolicyMfaRequired: boolean;
  privilegedMembersCount: number;
  organizationSecurityScore: number;
  archivedVaultCount: number;
  activeOwnersCount: number;
  securityAlertsLast7Days: number;
  focusedSecurityRecommendations: string[];
  onNavigateToTab: (tab: 'security-center' | 'policies' | 'audit-logs' | 'reports' | 'policy-engine', focus?: string) => void;
  onCopyCurrentViewLink: () => void;
}

export function OrganizationsSecurityCenterPanel({
  activeFocus,
  securityFocusLabel,
  staleMembersCount,
  inactiveMembersCount,
  lastOffboardVaultCount,
  isPolicyMfaRequired,
  privilegedMembersCount,
  organizationSecurityScore,
  archivedVaultCount,
  activeOwnersCount,
  securityAlertsLast7Days,
  focusedSecurityRecommendations,
  onNavigateToTab,
  onCopyCurrentViewLink,
}: OrganizationsSecurityCenterPanelProps) {
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-foreground">Review security findings</h2>
            <p className="mt-1 text-sm text-muted-foreground">Filter recommendations by the area you want to review.</p>
          </div>
          <Button
            type="button"
            variant="outline"
            className="h-8 border-border bg-card px-3 text-xs text-foreground hover:bg-card"
            onClick={onCopyCurrentViewLink}
          >
            Copy view link
          </Button>
        </div>
        <div className="mt-4 grid gap-3 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
          <div className="rounded-xl border border-border zk-org-inset p-3">
            <p className="text-xs font-semibold text-muted-foreground">Filter findings</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onNavigateToTab('security-center', 'members-risk')}
                className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                  activeFocus === 'members-risk'
                    ? 'border-violet-400/60 bg-violet-500/15 text-violet-700'
                    : 'border-border bg-card text-foreground hover:border-border hover:bg-card'
                }`}
              >
                Members Risk ({staleMembersCount + inactiveMembersCount})
              </button>
              <button
                type="button"
                onClick={() => onNavigateToTab('security-center', 'rotation')}
                className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                  activeFocus === 'rotation'
                    ? 'border-violet-400/60 bg-violet-500/15 text-violet-700'
                    : 'border-border bg-card text-foreground hover:border-border hover:bg-card'
                }`}
              >
                Rotation ({lastOffboardVaultCount})
              </button>
              <button
                type="button"
                onClick={() => onNavigateToTab('security-center', 'privileged')}
                className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                  activeFocus === 'privileged'
                    ? 'border-violet-400/60 bg-violet-500/15 text-violet-700'
                    : 'border-border bg-card text-foreground hover:border-border hover:bg-card'
                }`}
              >
                Privileged ({isPolicyMfaRequired ? 0 : privilegedMembersCount})
              </button>
              <button
                type="button"
                onClick={() => onNavigateToTab('security-center')}
                className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                  !activeFocus
                    ? 'border-violet-400/60 bg-violet-500/15 text-violet-700'
                    : 'border-border bg-card text-foreground hover:border-border hover:bg-card'
                }`}
              >
                All findings
              </button>
            </div>
          </div>
          <div className="rounded-xl border border-border zk-org-inset p-3">
            <p className="text-xs font-semibold text-muted-foreground">Security tools</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onNavigateToTab('policies')}
                className="rounded-full border border-border bg-card px-3 py-1 text-xs font-semibold text-foreground transition hover:border-border hover:bg-card"
              >
                Policies
              </button>
              <button
                type="button"
                onClick={() => onNavigateToTab('audit-logs', 'recent')}
                className="rounded-full border border-border bg-card px-3 py-1 text-xs font-semibold text-foreground transition hover:border-border hover:bg-card"
              >
                Audit Logs
              </button>
              <button
                type="button"
                onClick={() => onNavigateToTab('reports', 'mfa_compliance')}
                className="rounded-full border border-border bg-card px-3 py-1 text-xs font-semibold text-foreground transition hover:border-border hover:bg-card"
              >
                Reports
              </button>
              <button
                type="button"
                onClick={() => onNavigateToTab('policy-engine')}
                className="rounded-full border border-border bg-card px-3 py-1 text-xs font-semibold text-foreground transition hover:border-border hover:bg-card"
              >
                Policy Engine
              </button>
            </div>
          </div>
        </div>
      </div>
      {securityFocusLabel ? (
        <div className="inline-flex items-center gap-2 rounded-lg border border-violet-500/30 bg-violet-500/10 px-3 py-2 text-xs text-violet-700">
          Focused lane: {securityFocusLabel}
          <button type="button" className="underline underline-offset-2" onClick={() => onNavigateToTab('security-center')}>
            Clear
          </button>
        </div>
      ) : null}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <button
          type="button"
          onClick={() => onNavigateToTab('security-center')}
          className="rounded-xl border border-violet-500/25 bg-violet-500/10 p-4 text-left transition hover:border-violet-400/45 hover:bg-violet-500/15"
        >
          <p className="text-xs uppercase tracking-[0.14em] text-violet-700">Organization Score</p>
          <p className="mt-2 text-2xl font-bold text-foreground">{organizationSecurityScore}%</p>
        </button>
        <button
          type="button"
          onClick={() => onNavigateToTab('security-center', 'members-risk')}
          className="rounded-xl border border-rose-500/25 bg-rose-500/10 p-4 text-left transition hover:border-rose-400/45 hover:bg-rose-500/15"
        >
          <p className="text-xs uppercase tracking-[0.14em] text-rose-700">Members at Risk</p>
          <p className="mt-2 text-2xl font-bold text-foreground">{staleMembersCount + inactiveMembersCount}</p>
        </button>
        <button
          type="button"
          onClick={() => onNavigateToTab('audit-logs', 'recent')}
          className="rounded-xl border border-cyan-500/25 bg-cyan-500/10 p-4 text-left transition hover:border-cyan-400/45 hover:bg-cyan-500/15"
        >
          <p className="text-xs uppercase tracking-[0.14em] text-cyan-700">Vaults at Risk</p>
          <p className="mt-2 text-2xl font-bold text-foreground">{archivedVaultCount + (activeOwnersCount < 2 ? 1 : 0)}</p>
        </button>
        <button
          type="button"
          onClick={() => onNavigateToTab('security-center', 'rotation')}
          className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-4 text-left transition hover:border-amber-400/45 hover:bg-amber-500/15"
        >
          <p className="text-xs uppercase tracking-[0.14em] text-amber-700">Credentials Needing Rotation</p>
          <p className="mt-2 text-2xl font-bold text-foreground">{lastOffboardVaultCount}</p>
        </button>
        <button
          type="button"
          onClick={() => onNavigateToTab('security-center', 'privileged')}
          className="rounded-xl border border-indigo-500/25 bg-indigo-500/10 p-4 text-left transition hover:border-indigo-400/45 hover:bg-indigo-500/15"
        >
          <p className="text-xs uppercase tracking-[0.14em] text-indigo-700">Privileged Users Missing MFA</p>
          <p className="mt-2 text-2xl font-bold text-foreground">{isPolicyMfaRequired ? 0 : privilegedMembersCount}</p>
        </button>
        <button
          type="button"
          onClick={() => onNavigateToTab('audit-logs', 'recent')}
          className="rounded-xl border border-blue-500/25 bg-blue-500/10 p-4 text-left transition hover:border-blue-400/45 hover:bg-blue-500/15"
        >
          <p className="text-xs uppercase tracking-[0.14em] text-blue-700">Alerts in Last 7 Days</p>
          <p className="mt-2 text-2xl font-bold text-foreground">{securityAlertsLast7Days}</p>
        </button>
      </div>

      <div className="rounded-2xl border border-border bg-card p-4">
        <p className="text-sm font-semibold text-foreground">Recommendations</p>
        <div className="mt-3 grid gap-2 md:grid-cols-2">
          {focusedSecurityRecommendations.map((point) => (
            <div key={point} className="rounded-lg border border-border zk-org-inset px-3 py-2 text-xs text-foreground">
              {point}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
