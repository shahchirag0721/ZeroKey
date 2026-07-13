import type { ComponentType } from 'react';

type OverviewStripTabEntry = {
  tab: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
};

interface OrganizationsOverviewSectionStripPanelProps {
  activeTab: string;
  tabs: OverviewStripTabEntry[];
  onNavigateToTab: (tab: string) => void;
  onPrefetchTab: (tab: string) => void;
}

export function OrganizationsOverviewSectionStripPanel({
  activeTab,
  tabs,
  onNavigateToTab,
  onPrefetchTab,
}: OrganizationsOverviewSectionStripPanelProps) {
  return (
    <div className="mb-4">
      <div className="rounded-xl border border-cyan-500/20 bg-cyan-500/5 p-3">
        <p className="text-xs uppercase tracking-[0.12em] text-cyan-200">Workspace Entry Panels</p>
        <p className="mt-1 text-xs text-slate-300">
          Dashboard = live operations snapshot | Overview = architecture and readiness posture.
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {tabs.map((entry) => {
            const Icon = entry.icon;
            const isActive = entry.tab === activeTab;
            return (
              <button
                key={`overview-tab-nav-${entry.tab}`}
                type="button"
                onClick={() => onNavigateToTab(entry.tab)}
                onMouseEnter={() => onPrefetchTab(entry.tab)}
                onFocus={() => onPrefetchTab(entry.tab)}
                className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                  isActive
                    ? 'border-cyan-300/70 bg-cyan-500/20 text-cyan-50'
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
    </div>
  );
}
