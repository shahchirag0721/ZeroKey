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
      <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-slate-950/80 to-slate-900/55 p-4 shadow-[0_12px_30px_rgba(2,6,23,0.24)]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[11px] uppercase tracking-[0.14em] text-slate-400">Security Action Hub</p>
            <p className="mt-1 text-sm text-slate-300">Focus Lanes sirf isi page ko filter karte hain. Open Panels alag security pages kholte hain.</p>
          </div>
          <Button
            type="button"
            variant="outline"
            className="h-8 border-white/10 bg-slate-900/60 px-3 text-xs text-slate-200 hover:bg-slate-900"
            onClick={onCopyCurrentViewLink}
          >
            Copy view link
          </Button>
        </div>
        <div className="mt-4 grid gap-3 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
          <div className="rounded-xl border border-white/10 bg-black/20 p-3">
            <p className="text-[11px] uppercase tracking-[0.12em] text-slate-400">Focus Lanes</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onNavigateToTab('security-center', 'members-risk')}
                className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                  activeFocus === 'members-risk'
                    ? 'border-violet-400/60 bg-violet-500/15 text-violet-100'
                    : 'border-white/10 bg-slate-900/50 text-slate-200 hover:border-white/25 hover:bg-slate-900/70'
                }`}
              >
                Members Risk ({staleMembersCount + inactiveMembersCount})
              </button>
              <button
                type="button"
                onClick={() => onNavigateToTab('security-center', 'rotation')}
                className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                  activeFocus === 'rotation'
                    ? 'border-violet-400/60 bg-violet-500/15 text-violet-100'
                    : 'border-white/10 bg-slate-900/50 text-slate-200 hover:border-white/25 hover:bg-slate-900/70'
                }`}
              >
                Rotation ({lastOffboardVaultCount})
              </button>
              <button
                type="button"
                onClick={() => onNavigateToTab('security-center', 'privileged')}
                className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                  activeFocus === 'privileged'
                    ? 'border-violet-400/60 bg-violet-500/15 text-violet-100'
                    : 'border-white/10 bg-slate-900/50 text-slate-200 hover:border-white/25 hover:bg-slate-900/70'
                }`}
              >
                Privileged ({isPolicyMfaRequired ? 0 : privilegedMembersCount})
              </button>
              <button
                type="button"
                onClick={() => onNavigateToTab('security-center')}
                className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                  !activeFocus
                    ? 'border-violet-400/60 bg-violet-500/15 text-violet-100'
                    : 'border-white/10 bg-slate-900/50 text-slate-200 hover:border-white/25 hover:bg-slate-900/70'
                }`}
              >
                All Lanes View
              </button>
            </div>
          </div>
          <div className="rounded-xl border border-white/10 bg-black/20 p-3">
            <p className="text-[11px] uppercase tracking-[0.12em] text-slate-400">Open Panels (Separate Pages)</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onNavigateToTab('policies')}
                className="rounded-full border border-white/10 bg-slate-900/50 px-3 py-1 text-xs font-semibold text-slate-200 transition hover:border-white/25 hover:bg-slate-900/70"
              >
                Policies
              </button>
              <button
                type="button"
                onClick={() => onNavigateToTab('audit-logs', 'recent')}
                className="rounded-full border border-white/10 bg-slate-900/50 px-3 py-1 text-xs font-semibold text-slate-200 transition hover:border-white/25 hover:bg-slate-900/70"
              >
                Audit Logs
              </button>
              <button
                type="button"
                onClick={() => onNavigateToTab('reports', 'mfa_compliance')}
                className="rounded-full border border-white/10 bg-slate-900/50 px-3 py-1 text-xs font-semibold text-slate-200 transition hover:border-white/25 hover:bg-slate-900/70"
              >
                Reports
              </button>
              <button
                type="button"
                onClick={() => onNavigateToTab('policy-engine')}
                className="rounded-full border border-white/10 bg-slate-900/50 px-3 py-1 text-xs font-semibold text-slate-200 transition hover:border-white/25 hover:bg-slate-900/70"
              >
                Policy Engine
              </button>
            </div>
            <p className="mt-2 text-[11px] text-slate-400">
              Policies = rules set karte hain | Audit Logs = kaun kya kiya | Reports = summary/export | Policy Engine = advanced auto-rules
            </p>
          </div>
        </div>
      </div>
      {securityFocusLabel ? (
        <div className="inline-flex items-center gap-2 rounded-lg border border-violet-500/30 bg-violet-500/10 px-3 py-2 text-xs text-violet-100">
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
          <p className="text-xs uppercase tracking-[0.14em] text-violet-200">Organization Score</p>
          <p className="mt-2 text-2xl font-bold text-white">{organizationSecurityScore}%</p>
        </button>
        <button
          type="button"
          onClick={() => onNavigateToTab('security-center', 'members-risk')}
          className="rounded-xl border border-rose-500/25 bg-rose-500/10 p-4 text-left transition hover:border-rose-400/45 hover:bg-rose-500/15"
        >
          <p className="text-xs uppercase tracking-[0.14em] text-rose-200">Members at Risk</p>
          <p className="mt-2 text-2xl font-bold text-white">{staleMembersCount + inactiveMembersCount}</p>
        </button>
        <button
          type="button"
          onClick={() => onNavigateToTab('audit-logs', 'recent')}
          className="rounded-xl border border-cyan-500/25 bg-cyan-500/10 p-4 text-left transition hover:border-cyan-400/45 hover:bg-cyan-500/15"
        >
          <p className="text-xs uppercase tracking-[0.14em] text-cyan-200">Vaults at Risk</p>
          <p className="mt-2 text-2xl font-bold text-white">{archivedVaultCount + (activeOwnersCount < 2 ? 1 : 0)}</p>
        </button>
        <button
          type="button"
          onClick={() => onNavigateToTab('security-center', 'rotation')}
          className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-4 text-left transition hover:border-amber-400/45 hover:bg-amber-500/15"
        >
          <p className="text-xs uppercase tracking-[0.14em] text-amber-200">Credentials Needing Rotation</p>
          <p className="mt-2 text-2xl font-bold text-white">{lastOffboardVaultCount}</p>
        </button>
        <button
          type="button"
          onClick={() => onNavigateToTab('security-center', 'privileged')}
          className="rounded-xl border border-indigo-500/25 bg-indigo-500/10 p-4 text-left transition hover:border-indigo-400/45 hover:bg-indigo-500/15"
        >
          <p className="text-xs uppercase tracking-[0.14em] text-indigo-200">Privileged Users Missing MFA</p>
          <p className="mt-2 text-2xl font-bold text-white">{isPolicyMfaRequired ? 0 : privilegedMembersCount}</p>
        </button>
        <button
          type="button"
          onClick={() => onNavigateToTab('audit-logs', 'recent')}
          className="rounded-xl border border-blue-500/25 bg-blue-500/10 p-4 text-left transition hover:border-blue-400/45 hover:bg-blue-500/15"
        >
          <p className="text-xs uppercase tracking-[0.14em] text-blue-200">Alerts in Last 7 Days</p>
          <p className="mt-2 text-2xl font-bold text-white">{securityAlertsLast7Days}</p>
        </button>
      </div>

      <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-slate-950/75 to-slate-900/45 p-4 shadow-[0_12px_30px_rgba(2,6,23,0.24)]">
        <p className="text-sm font-semibold text-white">Recommendations</p>
        <div className="mt-3 grid gap-2 md:grid-cols-2">
          {focusedSecurityRecommendations.map((point) => (
            <div key={point} className="rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-xs text-slate-200">
              {point}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
