import { Button } from '@/components/ui/button';

type IdentityLifecycleStripTabEntry = {
  tab: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  focus?: string;
};

interface OrganizationsIdentityLifecycleStripPanelProps {
  activeTab: string;
  tabs: IdentityLifecycleStripTabEntry[];
  onNavigateToTab: (tab: string, focus?: string) => void;
  onCopyCurrentViewLink: () => void;
  ssoEnabled: boolean;
  scimEnabled: boolean;
  activeSessionsCount: number;
  activeContinuityCount: number;
}

export function OrganizationsIdentityLifecycleStripPanel({
  activeTab,
  tabs,
  onNavigateToTab,
  onCopyCurrentViewLink,
  ssoEnabled,
  scimEnabled,
  activeSessionsCount,
  activeContinuityCount,
}: OrganizationsIdentityLifecycleStripPanelProps) {
  return (
    <div className="mb-4 space-y-3">
      <div className="rounded-xl border border-sky-500/20 bg-sky-500/5 p-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-xs uppercase tracking-[0.12em] text-sky-200">Identity & Lifecycle Panels</p>
            <p className="mt-1 text-xs text-slate-300">
              Session Control aur Continuity Check yahi section ke part hain. Panel switch se alag page khulta hai, data context same organization ka rehta hai.
            </p>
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
        <div className="mt-2 flex flex-wrap gap-2">
          {tabs.map((entry) => {
            const Icon = entry.icon;
            const isActive = entry.tab === activeTab;
            return (
              <button
                key={`identity-lifecycle-panel-nav-${entry.tab}`}
                type="button"
                onClick={() => onNavigateToTab(entry.tab, entry.focus)}
                className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                  isActive
                    ? 'border-sky-300/70 bg-sky-500/20 text-sky-50'
                    : 'border-white/10 bg-slate-900/55 text-slate-200 hover:border-white/25 hover:bg-slate-900/75'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {entry.label}
              </button>
            );
          })}
        </div>
      </div>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-100">
          SSO: <span className="font-semibold text-white">{ssoEnabled ? 'Enabled' : 'Not Configured'}</span>
        </div>
        <div className="rounded-lg border border-cyan-500/25 bg-cyan-500/10 px-3 py-2 text-xs text-cyan-100">
          SCIM: <span className="font-semibold text-white">{scimEnabled ? 'Enabled' : 'Not Configured'}</span>
        </div>
        <div className="rounded-lg border border-indigo-500/25 bg-indigo-500/10 px-3 py-2 text-xs text-indigo-100">
          Active Sessions: <span className="font-semibold text-white">{activeSessionsCount}</span>
        </div>
        <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
          Active Continuity: <span className="font-semibold text-white">{activeContinuityCount}</span>
        </div>
      </div>
    </div>
  );
}
