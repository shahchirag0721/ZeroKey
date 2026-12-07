import { Layers3 } from 'lucide-react';
import type { OrganizationGroupSummary } from '@/lib/organizationApi';

interface AdminConsoleGroupsAdminPanelProps {
  groups: OrganizationGroupSummary[];
  formatDateTime: (value: string) => string;
}

export function AdminConsoleGroupsAdminPanel({
  groups,
  formatDateTime,
}: AdminConsoleGroupsAdminPanelProps) {
  return (
    <section className="rounded-2xl border border-border bg-background/40 p-5 shadow-glass backdrop-blur-2xl">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xl font-semibold text-foreground">Role Groups</p>
        <Layers3 className="h-5 w-5 text-muted-foreground" />
      </div>
      <p className="mt-1 text-sm text-muted-foreground">Department/project assignment layer for scoped delegated administration.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {groups.length === 0 ? (
          <div className="rounded-xl border border-border bg-black/20 px-4 py-6 text-sm text-muted-foreground">
            No groups available for selected organization.
          </div>
        ) : (
          groups.map((group) => (
            <div key={group.id} className="rounded-xl border border-border bg-black/20 p-4">
              <p className="text-sm font-semibold text-foreground">{group.name}</p>
              <p className="mt-1 text-xs text-muted-foreground line-clamp-2">{group.description || 'No description'}</p>
              <p className="mt-3 text-xs text-muted-foreground">Members: {group.memberCount}</p>
              <p className="text-xs text-muted-foreground">Updated: {formatDateTime(group.updatedAt)}</p>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
