import SyncIndicator from '@/components/ui/SyncIndicator';
import VaultItemIcon from '@/components/vault/VaultItemIcon';
import { useMemo, useState } from 'react';
import { ArrowRight, Check, Eye, EyeOff, Info, Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Switch } from '@/components/ui/switch';
import { ZeroKeyMark } from '@/components/ui/ZeroKeyLoader';
import type { TravelModePreset, TravelModeState } from '@/lib/travelModeState';
import TravelArtwork from './TravelArtwork';
import '@/styles/travel-workspace.css';

export type TravelVaultItem = {
  id: string; title: string; username: string; url: string; itemType: string;
  category: 'personal' | 'work' | 'finance'; updatedAt: string; decryptError: boolean;
};
type Props = {
  isUnlocked: boolean; isLoading: boolean; isSaving: boolean; hasLoaded: boolean; loadError: string | null;
  items: TravelVaultItem[]; selectedPreset: TravelModePreset | null; hiddenIds: string[];
  storedState: TravelModeState; hasPendingChanges: boolean;
  onPreset: (preset: TravelModePreset) => void; onToggleItem: (id: string) => void;
  onToggle: (enabled: boolean) => void; onRefresh: () => void;
};
const packingStyles = [
  { id: 'minimal' as const, name: 'Pack light', description: 'Keep up to 3 suggested essentials visible. Review the selection below.' },
  { id: 'work' as const, name: 'Work trip', description: 'Keep work-category items visible; hide personal and finance items.' },
  { id: 'finance' as const, name: 'Leave finances behind', description: 'Hide finance-category entries from the normal vault view.' },
  { id: 'custom' as const, name: 'Your own list', description: 'Choose exactly which entries stay visible in the normal vault view.' },
];

export default function TravelWorkspace(props: Props) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'visible' | 'hidden'>('all');
  const available = props.isUnlocked && props.hasLoaded && !props.isLoading && !props.loadError;
  const busy = props.isLoading || props.isSaving;
  const hiddenSet = useMemo(() => new Set(props.hiddenIds), [props.hiddenIds]);
  const hidden = props.items.filter(item => hiddenSet.has(item.id)).length;
  const visible = props.items.length - hidden;
  const shown = useMemo(() => !available ? [] : props.items.filter(item => {
    const matches = `${item.title} ${item.username}`.toLowerCase().includes(query.trim().toLowerCase());
    return matches && (filter === 'all' || (filter === 'hidden' ? hiddenSet.has(item.id) : !hiddenSet.has(item.id)));
  }), [available, props.items, hiddenSet, filter, query]);
  const selectedName = packingStyles.find(item => item.id === props.selectedPreset)?.name || 'Choose a packing style';
  const appliedName = packingStyles.find(item => item.id === props.storedState.preset)?.name || 'Custom selection';
  const canActivate = available && props.items.length > 0 && !!props.selectedPreset && !busy;
  return <div className="zk-travel">
    <header className="zk-travel-heading"><div><p className="zk-travel-eyebrow">LESS ON DISPLAY. MORE INTENTIONAL.</p><h1>Travel Mode</h1><p>A lighter view of your vault, wherever you’re headed.</p></div><button className="zk-travel-refresh zk-heading-action" type="button" onClick={props.onRefresh} disabled={busy || !props.isUnlocked}><SyncIndicator busy={props.isLoading}/>Refresh items</button></header>
    <section className="zk-travel-departure"><div className="zk-travel-visual"><TravelArtwork /></div><div className="zk-travel-intro"><p className="zk-travel-eyebrow">PACK YOUR DIGITAL ESSENTIALS</p><h2>Take what you need.<br /><em>Leave the rest out of view.</em></h2><p>Choose a preset or build your own visible list. Review it first, then activate Travel Mode on this browser.</p><ol className="zk-travel-steps"><li><span>1</span>Choose</li><li><span>2</span>Review</li><li><span>3</span>Activate</li></ol></div></section>
    <section className="zk-travel-ticket" aria-label="Travel Mode controls">
      <div className="zk-travel-ticket-status"><p className="zk-travel-eyebrow">TRAVEL CONTROLS</p><div className="zk-travel-live-state"><strong>{props.storedState.enabled ? 'Travel Mode is on' : 'Travel Mode is off'}</strong><Switch checked={props.storedState.enabled} onCheckedChange={props.onToggle} disabled={props.isSaving || (!props.storedState.enabled && !canActivate)} aria-label="Travel Mode active" /></div><p>{props.storedState.enabled ? `${appliedName} · ${props.storedState.hiddenItemIds.length} hidden in the applied list.` : 'Your normal vault view is unchanged.'}</p></div>
      <div className="zk-travel-ticket-draft"><span>Draft packing list</span><h3>{selectedName}</h3><dl><div><dt>Visible</dt><dd>{available ? visible : '—'}</dd></div><div><dt>Hidden</dt><dd>{available ? hidden : '—'}</dd></div></dl></div>
      <div className="zk-travel-ticket-action">{props.storedState.enabled && props.hasPendingChanges ? <><p className="zk-travel-pending" role="status">Unapplied changes · your active list has not changed.</p><button className="zk-travel-apply" type="button" disabled={!canActivate} onClick={() => props.onToggle(true)}>Apply this list<ArrowRight size={16} /></button></> : !props.storedState.enabled ? <p>{!props.selectedPreset ? 'Choose a packing style, review the items, then switch Travel Mode on.' : 'Review the items, then use the switch to activate this list.'}</p> : <p>Switch off any time to restore the normal vault view.</p>}</div>
    </section>
    <div className="zk-travel-boundary"><Info size={18} /><p><strong>A visibility filter, not a security boundary.</strong> This browser’s normal vault view hides selected entries. They remain stored and are not removed from your account or other devices.</p></div>

    <div className="zk-travel-planner">
      <aside className="zk-travel-packing"><header><p className="zk-travel-eyebrow">01 / CHOOSE YOUR STYLE</p><h2>How are you packing?</h2></header><div className="zk-travel-presets" role="group" aria-label="Travel presets">{packingStyles.map(style => <button type="button" key={style.id} aria-pressed={props.selectedPreset === style.id} onClick={() => props.onPreset(style.id)} disabled={!available || busy}><TravelArtwork kind={style.id} /><span><strong>{style.name}</strong><span>{style.description}</span></span><i aria-hidden="true">{props.selectedPreset === style.id && <Check size={13} />}</i></button>)}</div><p className="zk-travel-auto-note">Work and finance categories are inferred from item details. Always review the suggestions; use Your own list to make corrections.</p>

      </aside>

      <section className="zk-travel-inventory" aria-labelledby="travel-inventory-title"><header><p className="zk-travel-eyebrow">02 / REVIEW BEFORE YOU GO</p><h2 id="travel-inventory-title">Your packing list</h2><p>This is a draft preview. This configuration page shows both visible and hidden entries.</p><div className="zk-travel-preview-total"><span><Eye size={15} /><strong>{available ? visible : '—'}</strong> visible</span><span><EyeOff size={15} /><strong>{available ? hidden : '—'}</strong> hidden</span></div></header>
        <div className="zk-travel-tools"><label className="zk-travel-search"><Search size={17} /><span className="sr-only">Search packing list</span><input type="search" placeholder="Find an item…" value={query} onChange={event => setQuery(event.target.value)} disabled={!available} /></label><div className="zk-travel-filters" aria-label="Filter packing list">{(['all', 'visible', 'hidden'] as const).map(value => <button type="button" key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{value === 'all' ? 'All items' : value === 'visible' ? 'Visible' : 'Hidden'}</button>)}</div></div>
        <div className="zk-travel-scroll" role="region" aria-label="Scrollable packing list" tabIndex={0}>
        {!props.isUnlocked ? <div className="zk-travel-empty"><h3>Unlock to plan your list.</h3><p>Your item names stay private while the vault is locked.</p></div> : props.isLoading ? <div className="zk-travel-empty" role="status"><ZeroKeyMark size={35} /><h3>Unpacking your vault inventory…</h3><p>Loading your account’s items for the preview.</p></div> : props.loadError ? <div className="zk-travel-empty" role="alert"><h3>Your list could not be refreshed.</h3><p>{props.loadError}</p><button type="button" onClick={props.onRefresh}>Try again<ArrowRight size={15} /></button></div> : !props.hasLoaded ? <div className="zk-travel-empty"><h3>No inventory loaded yet.</h3><p>Refresh the list before choosing a preset.</p></div> : props.items.length === 0 ? <div className="zk-travel-empty"><h3>Start with an item in your vault.</h3><p>Once you have saved entries, you can choose what stays visible here.</p><Link to="/dashboard/vault">Open your vault<ArrowRight size={15} /></Link></div> : shown.length === 0 ? <div className="zk-travel-empty"><h3>No items match this view.</h3><p>Try a different search or filter.</p><button type="button" onClick={() => { setQuery(''); setFilter('all'); }}>Clear filters</button></div> : <ul className="zk-travel-items">{shown.map(item => <li key={item.id} data-hidden={hiddenSet.has(item.id)}><VaultItemIcon itemType={item.itemType} /><div className="zk-travel-item-copy"><h3>{item.title}</h3><p>{item.username || 'No username'}</p><small>{item.category} · {item.itemType}</small></div><div className="zk-travel-item-control"><span>{hiddenSet.has(item.id) ? 'Hidden' : 'Visible'}</span><Switch checked={!hiddenSet.has(item.id)} onCheckedChange={() => props.onToggleItem(item.id)} disabled={props.selectedPreset !== 'custom' || busy} aria-label={`Show ${item.title} in normal vault view`} /></div></li>)}</ul>}
        </div>
        <footer><Info size={15} /><span>{props.selectedPreset === 'custom' ? 'Toggle an item to change the draft. Active changes need Apply this list.' : 'Choose Your own list to adjust individual items.'}</span></footer>
      </section>

    </div>
    <section className="zk-travel-return"><span aria-hidden="true">↩</span><div><h2>Back from your trip?</h2><p>Switch Travel Mode off to restore your normal vault view. There is nothing to re-import.</p></div><Link to="/dashboard/vault">Return to vault<ArrowRight size={16} /></Link></section>
  </div>;
}
