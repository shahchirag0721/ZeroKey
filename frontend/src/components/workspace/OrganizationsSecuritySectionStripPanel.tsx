type SecurityStripTabEntry = {
  tab: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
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
    <div className="mb-4 space-y-3">
      <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-xs uppercase tracking-[0.12em] text-amber-200">Security Panels (Separate Pages)</p>
            <p className="mt-1 text-xs text-slate-300">
              Panel switch karte hi alag page open hota hai. Isliye ek panel ka data dusre panel se alag dikhega.
            </p>
          </div>
          {activeTab !== 'security-center' ? (
            <button
              type="button"
              onClick={() => onNavigateToTab('security-center')}
              className="rounded-full border border-white/10 bg-slate-900/60 px-3 py-1 text-xs font-semibold text-slate-200 transition hover:border-white/25 hover:bg-slate-900/80"
            >
              Back to Security Center
            </button>
          ) : null}
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          {tabs.map((entry) => {
            const Icon = entry.icon;
            const isActive = entry.tab === activeTab;
            return (
              <button
                key={`security-panel-nav-${entry.tab}`}
                type="button"
                onClick={() => onNavigateToTab(entry.tab, entry.focus)}
                className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                  isActive
                    ? 'border-amber-300/70 bg-amber-500/20 text-amber-50'
                    : 'border-white/10 bg-slate-900/55 text-slate-200 hover:border-white/25 hover:bg-slate-900/75'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {entry.label}
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-[11px] text-slate-400">
          Policies = rules set karte hain | Audit Logs = kaun kya kiya | Reports = summary/export
        </p>
      </div>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-lg border border-violet-500/25 bg-violet-500/10 px-3 py-2 text-xs text-violet-100">
          Security Score: <span className="font-semibold text-white">{organizationSecurityScore}%</span>
        </div>
        <div className="rounded-lg border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-xs text-rose-100">
          Members at Risk: <span className="font-semibold text-white">{membersAtRiskCount}</span>
        </div>
        <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
          Rotation Needed: <span className="font-semibold text-white">{rotationNeededCount}</span>
        </div>
        <div className="rounded-lg border border-blue-500/25 bg-blue-500/10 px-3 py-2 text-xs text-blue-100">
          Alerts 7 Days: <span className="font-semibold text-white">{securityAlertsLast7Days}</span>
        </div>
      </div>
    </div>
  );
}
