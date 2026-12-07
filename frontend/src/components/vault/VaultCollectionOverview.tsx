import { useMemo } from 'react';
import { ArrowUpRight, FolderOpen, Layers3, Star } from 'lucide-react';
import { getPasswordHealth } from '@/lib/vaultInsights';
import type { VaultSecurityItem } from '@/lib/vaultSecurity';
import { PasswordHealthBreakdown } from '@/components/workspace/VaultInsights';
import WorkspaceIllustration from '@/components/workspace/WorkspaceIllustration';

type Props = {
  items: (VaultSecurityItem & { favorite?: boolean; sshFavorite?: boolean })[];
  folders: number;
  available: boolean;
  onFilterChange: (filter: string) => void;
};

export default function VaultCollectionOverview({ items, folders, available, onFilterChange }: Props) {
  const health = useMemo(() => getPasswordHealth(available ? items : []), [available, items]);
  const favorites = available ? items.filter(item => item.favorite || (item.itemType === 'sshkey' && item.sshFavorite)).length : 0;
  return (
    <section className="zk-vault-overview" aria-label="Your collection at a glance">
      <div className="zk-personal-vault-collection">
        <header><h2>Vault collection</h2><WorkspaceIllustration kind="keys" /></header>
        <div className="zk-vault-counts">
          <button type="button" onClick={() => onFilterChange('all')} disabled={!available}><Layers3 /><strong>{available ? items.length : '—'}</strong><span>Saved items<ArrowUpRight /></span></button>
          <button type="button" onClick={() => onFilterChange('favorites')} disabled={!available}><Star /><strong>{available ? favorites : '—'}</strong><span>Favorites<ArrowUpRight /></span></button>
          <div><FolderOpen /><strong>{available ? folders : '—'}</strong><span>Folders</span></div>
        </div>
      </div>
      <div className="zk-vault-health"><PasswordHealthBreakdown stats={health.stats} available={available} /><p className="zk-vault-health-note">Local password categories, not a guarantee of safety.{health.unavailable > 0 ? ` ${health.unavailable} unreadable login(s) excluded.` : ''}</p></div>
    </section>
  );
}
