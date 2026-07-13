import type { LucideIcon } from 'lucide-react';

export type OrganizationAccessTabId =
  | 'members'
  | 'roles'
  | 'groups'
  | 'invite-revoke'
  | 'approvals'
  | 'offboarding';

export type OrganizationAccessTabEntry = {
  tab: OrganizationAccessTabId;
  label: string;
  icon: LucideIcon;
};

interface OrganizationsAccessTabProps {
  activeTab: OrganizationAccessTabId;
  tabs: OrganizationAccessTabEntry[];
  incomingInvitesCount: number;
  onSelectTab: (tab: OrganizationAccessTabId) => void;
  onPrefetchTab?: (tab: OrganizationAccessTabId) => void;
}

export function OrganizationsAccessTab({
  activeTab,
  tabs,
  incomingInvitesCount,
  onSelectTab,
  onPrefetchTab,
}: OrganizationsAccessTabProps) {
  return (
    <div className="mb-4">
      <div className="rounded-xl border border-violet-500/20 bg-violet-500/5 p-3">
        <p className="text-xs uppercase tracking-[0.12em] text-violet-200">Access Panels</p>
        <p className="mt-1 text-xs text-slate-300">
          Members lifecycle, role authority, group mappings, invite flow, approvals, and offboarding controls.
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {tabs.map((entry) => {
            const Icon = entry.icon;
            const isActive = entry.tab === activeTab;
            return (
              <button
                key={`access-tab-nav-${entry.tab}`}
                type="button"
                onClick={() => onSelectTab(entry.tab)}
                onMouseEnter={() => onPrefetchTab?.(entry.tab)}
                onFocus={() => onPrefetchTab?.(entry.tab)}
                className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                  isActive
                    ? 'border-violet-300/70 bg-violet-500/20 text-violet-50'
                    : 'border-white/10 bg-slate-900/55 text-slate-200 hover:border-white/25 hover:bg-slate-900/75'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {entry.label}
                {entry.tab === 'invite-revoke' && incomingInvitesCount > 0 ? (
                  <span className="ml-1 inline-flex min-w-5 items-center justify-center rounded-full border border-cyan-400/40 bg-cyan-500/20 px-1.5 py-0.5 text-[10px] leading-none text-cyan-100">
                    {incomingInvitesCount}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
