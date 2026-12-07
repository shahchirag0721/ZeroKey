import type { ComponentType } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { OrganizationVaultArtwork } from './OrganizationVaultArtwork';
import '@/styles/organization-vaults.css';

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
    <nav className="zk-vault-section-nav" aria-label="Vault sections">{tabs.map(tab => (
      <button
        type="button"
        key={tab.tab}
        aria-current={activeTab === tab.tab ? 'page' : undefined}
        onClick={() => onNavigateToTab(tab.tab)}
        onMouseEnter={() => onPrefetchTab(tab.tab)}
        onFocus={() => onPrefetchTab(tab.tab)}
      >

        <OrganizationVaultArtwork kind={tab.tab === 'items' ? 'items' : 'library'} />

        <span>
          <strong>{tab.label}</strong>
          <small>{tab.tab === 'items' ? 'Browse records & their history' : 'Organize collections & access'}</small>
        </span>

        <ArrowUpRight size={17} aria-hidden="true" />

      </button>
    ))}</nav>
  );
}
