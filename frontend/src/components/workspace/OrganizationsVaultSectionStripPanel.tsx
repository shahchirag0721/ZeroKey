import type { ComponentType } from 'react';

type VaultStripTabEntry = {
  tab: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
};

interface OrganizationsVaultSectionStripPanelProps {
  activeTab: string;
  tabs: VaultStripTabEntry[];
  onNavigateToTab: (tab: string) => void;
  onPrefetchTab: (tab: string) => void;
}

export function OrganizationsVaultSectionStripPanel({
  activeTab,
  tabs,
  onNavigateToTab,
  onPrefetchTab,
}: OrganizationsVaultSectionStripPanelProps) {
  return (
    <div className="mb-4">
      <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3">
        <p className="text-xs uppercase tracking-[0.12em] text-emerald-200">Vault Panels</p>
        <p className="mt-1 text-xs text-slate-300">
          Shared Vaults panel structure manage karta hai, Items panel secret lifecycle manage karta hai.
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {tabs.map((entry) => {
            const Icon = entry.icon;
            const isActive = entry.tab === activeTab;
            return (
              <button
                key={`vault-panel-nav-${entry.tab}`}
                type="button"
                onClick={() => onNavigateToTab(entry.tab)}
                onMouseEnter={() => onPrefetchTab(entry.tab)}
                onFocus={() => onPrefetchTab(entry.tab)}
                className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                  isActive
                    ? 'border-emerald-300/70 bg-emerald-500/20 text-emerald-50'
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
