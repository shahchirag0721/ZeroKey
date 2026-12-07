import { useId, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import SyncIndicator from '@/components/ui/SyncIndicator';
import { OrganizationPageIntro } from './OrganizationPageIntro';
import { ORGANIZATION_HOME_PAGES, type OrganizationHomePage } from '@/lib/organizationHomeNavigation';
import type { OrganizationRole } from '@/lib/organizationApi';
import '@/styles/organization-overview.css';
import '@/styles/organization-home.css';

export function OrganizationHomeHeader({ page, organizations, selectedId, loading, onSelect, onRefresh, selectorRef, actions }: {
  page: OrganizationHomePage;
  organizations: { id: string; name: string; role: OrganizationRole }[];
  selectedId: string;
  loading: boolean;
  onSelect: (id: string) => void;
  onRefresh?: () => void;
  selectorRef?: (select: HTMLSelectElement | null) => void;
  actions?: ReactNode;
}) {
  const id = useId();
  const { label, description } = ORGANIZATION_HOME_PAGES[page];
  return <header className="zk-org-home-header" data-page={page}>
    <OrganizationPageIntro label="Organization" title={label} description={description} tone={page === 'overview' ? 'mint' : 'blue'} />
    <div className="zk-org-home-controls">
      <label htmlFor={id}>
        Workspace
        <select id={id} ref={selectorRef} value={selectedId} disabled={organizations.length === 0} onChange={event => onSelect(event.target.value)}>
          <option value="" disabled>Select organization</option>
          {organizations.map(org => <option key={org.id} value={org.id}>{org.name}</option>)}
        </select>
      </label>
      {actions ?? <Button variant="outline" type="button" aria-label="Refresh organizations" onClick={onRefresh} disabled={loading}><SyncIndicator busy={loading} />{loading ? 'Refreshing…' : 'Refresh'}</Button>}
    </div>
  </header>;
}
