import { useLayoutEffect, useRef } from 'react';
import { AccessArtwork, type AccessArtworkKind } from './AccessArtwork';
import '@/styles/organization-access.css';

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
};

interface OrganizationsAccessTabProps {
  activeTab: OrganizationAccessTabId;
  tabs: OrganizationAccessTabEntry[];
  incomingInvitesCount: number;
  onSelectTab: (tab: OrganizationAccessTabId) => void;
  onPrefetchTab?: (tab: OrganizationAccessTabId) => void;
}

const accessArtwork: Record<OrganizationAccessTabId, AccessArtworkKind> = {
  members: 'members',
  roles: 'roles',
  groups: 'groups',
  'invite-revoke': 'invites',
  approvals: 'approvals',
  offboarding: 'offboarding',
};

export function OrganizationsAccessTab({
  activeTab,
  tabs,
  incomingInvitesCount,
  onSelectTab,
  onPrefetchTab,
}: OrganizationsAccessTabProps) {
  const row = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const nav = row.current;
    const current = nav?.querySelector('[aria-current="page"]');
    if (!nav || !current || nav.scrollWidth <= nav.clientWidth) return;

    const rowBounds = nav.getBoundingClientRect();
    const tabBounds = current.getBoundingClientRect();
    if (tabBounds.left < rowBounds.left + 5) {
      nav.scrollLeft += tabBounds.left - rowBounds.left - 5;
    } else if (tabBounds.right > rowBounds.right - 5) {
      nav.scrollLeft += tabBounds.right - rowBounds.right + 5;
    }
  }, [activeTab, tabs]);

  return (
    <div className="zk-access-nav">
      <nav ref={row} aria-label="Organization access sections">
        {tabs.map(({ tab, label }) => (
          <button
            key={tab}
            type="button"
            aria-label={label}
            aria-current={tab === activeTab ? 'page' : undefined}
            onClick={() => onSelectTab(tab)}
            onMouseEnter={() => onPrefetchTab?.(tab)}
            onFocus={() => onPrefetchTab?.(tab)}
          >
            <AccessArtwork kind={accessArtwork[tab]} />
            <span>{label}</span>
            {tab === 'invite-revoke' && incomingInvitesCount > 0 && (
              <span className="zk-org-heading-action-count" aria-hidden="true">{incomingInvitesCount}</span>
            )}
          </button>
        ))}
      </nav>
    </div>
  );
}
