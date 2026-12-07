import { ZeroKeyMark } from '@/components/ui/ZeroKeyLoader';
import { ArrowLeft, ArrowRight, Check, ChevronDown, CircleAlert, Eye, EyeOff, FileText, Plus, RefreshCw, Search, Trash2 } from 'lucide-react';
import { useState, type Dispatch, type SetStateAction } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { OrganizationVaultArtwork } from './OrganizationVaultArtwork';
import '@/styles/organization-vaults.css';
import type {
  OrganizationItemPayload,
  OrganizationItemSummary,
  OrganizationItemType,
  OrganizationItemVersionSummary,
  OrganizationVaultSummary,
} from '@/lib/organizationApi';

type OrganizationItemStatusFilter = 'all' | 'active' | 'deleted';

type ItemStats = {
  total: number;
  active: number;
  deleted: number;
  visible: number;
};

interface OrganizationsItemsPanelProps {
  itemStats: ItemStats;
  selectedVault: OrganizationVaultSummary | null;
  navigateToTab: (tab: 'shared-vaults' | 'items', focus?: string) => void;
  refreshItems: (organizationId: string, vaultId: string, includeDeleted: boolean) => void;
  selectedOrganizationId: string;
  selectedVaultId: string;
  includeDeletedItems: boolean;
  isItemsLoading: boolean;
  itemsLoadError: boolean;
  activeFocus: string;
  itemSearchQuery: string;
  setItemSearchQuery: Dispatch<SetStateAction<string>>;
  itemTypeFilter: 'all' | OrganizationItemType;
  setItemTypeFilter: Dispatch<SetStateAction<'all' | OrganizationItemType>>;
  itemStatusFilter: OrganizationItemStatusFilter;
  setItemStatusFilter: Dispatch<SetStateAction<OrganizationItemStatusFilter>>;
  itemTypes: OrganizationItemType[];
  itemTypeLabels: Record<OrganizationItemType, string>;
  setIncludeDeletedItems: Dispatch<SetStateAction<boolean>>;
  itemsAccessBlocked: boolean;
  canEncryptSharedItems: boolean;
  selectedItem: OrganizationItemSummary | null;
  itemFormType: OrganizationItemType;
  setItemFormType: Dispatch<SetStateAction<OrganizationItemType>>;
  itemFormPayload: OrganizationItemPayload;
  setItemFormPayload: Dispatch<SetStateAction<OrganizationItemPayload>>;
  handleCreateItem: () => void;
  isItemActionBusy: boolean;
  handleUpdateItem: () => void;
  handleResetItemForm: () => void;
  itemMoveTargetVaultId: string;
  setItemMoveTargetVaultId: Dispatch<SetStateAction<string>>;
  vaults: OrganizationVaultSummary[];
  handleMoveItem: () => void;
  filteredOrganizationItems: OrganizationItemSummary[];
  organizationItems: OrganizationItemSummary[];
  selectedItemId: string;
  setSelectedItemId: Dispatch<SetStateAction<string>>;
  formatDateTime: (value: string | null) => string;
  handleDeleteItem: () => void;
  handleRestoreItem: () => void;
  itemVersions: OrganizationItemVersionSummary[];
  refreshItemVersions: (organizationId: string, itemId: string) => void;
  isItemVersionsLoading: boolean;
}

export function OrganizationsItemsPanel({
  itemStats,
  selectedVault,
  navigateToTab,
  refreshItems,
  selectedOrganizationId,
  selectedVaultId,
  includeDeletedItems,
  isItemsLoading,
  itemsLoadError,
  activeFocus,
  itemSearchQuery,
  setItemSearchQuery,
  itemTypeFilter,
  setItemTypeFilter,
  itemStatusFilter,
  setItemStatusFilter,
  itemTypes,
  itemTypeLabels,
  setIncludeDeletedItems,
  itemsAccessBlocked,
  canEncryptSharedItems,
  selectedItem,
  itemFormType,
  setItemFormType,
  itemFormPayload,
  setItemFormPayload,
  handleCreateItem,
  isItemActionBusy,
  handleUpdateItem,
  handleResetItemForm,
  itemMoveTargetVaultId,
  setItemMoveTargetVaultId,
  vaults,
  handleMoveItem,
  filteredOrganizationItems,
  organizationItems,
  selectedItemId,
  setSelectedItemId,
  formatDateTime,
  handleDeleteItem,
  handleRestoreItem,
  itemVersions,
  refreshItemVersions,
  isItemVersionsLoading,
}: OrganizationsItemsPanelProps) {
  const canWrite = !!selectedVault?.permissions.canWrite && selectedVault.status === 'active' && !itemsAccessBlocked;
  const canEdit = canWrite && canEncryptSharedItems && !selectedItem?.deletedAt;
  const itemTypeLabel = (value: string) => {
    const knownType = itemTypes.find(type => type === value);
    return knownType ? itemTypeLabels[knownType] : 'Item';
  };
  return <div className="zk-vault-page zk-vault-items">


    <header className="zk-vault-items-header">


      <OrganizationVaultArtwork kind="items" />


      <div>
        <p className="zk-vault-eyebrow">INSIDE YOUR VAULT</p>
        <h2>{selectedVault?.name || 'Vault items'}</h2>
        <p>{selectedVault ? 'Find, organize and maintain your team’s shared records.' : 'Choose a shared vault to browse its collection.'}</p>
      </div>


      <div className="zk-vault-actions">
        <Button variant="outline" onClick={() => navigateToTab('shared-vaults')}>
          <ArrowLeft size={16} />
          Vaults
        </Button>
        <Button className="zk-vault-primary" onClick={handleResetItemForm} disabled={!canWrite || !canEncryptSharedItems || isItemActionBusy}>
          <Plus size={16} />
          New item
        </Button>
      </div>


    </header>


    {!selectedVault ? <section className="zk-vault-empty zk-vault-empty-page">
      <OrganizationVaultArtwork kind="library" />
      <h3>Select a shared vault</h3>
      <p>Choose a collection to view its items.</p>
      <Button variant="outline" onClick={() => navigateToTab('shared-vaults')}>
        Browse shared vaults
        <ArrowRight size={16} />
      </Button>
    </section> : itemsAccessBlocked ? <section className="zk-vault-empty zk-vault-empty-page">
      <OrganizationVaultArtwork kind="permissions" />
      <h3>Item access is restricted</h3>
      <p>Your role or vault permissions do not allow you to view these records.</p>
      <Button variant="outline" onClick={() => navigateToTab('shared-vaults')}>Back to vaults</Button>
      <Button
        variant="outline"
        disabled={isItemsLoading}
        onClick={() => void refreshItems(selectedOrganizationId, selectedVaultId, includeDeletedItems)}
      >{isItemsLoading ? 'Checking access…' : 'Refresh access'}</Button>
    </section> : <>
      {canWrite && !canEncryptSharedItems && (
        <div className="zk-vault-hint flex items-start gap-2" role="status">
          <CircleAlert className="shrink-0" size={16} aria-hidden="true" />
          Shared item creation and editing are unavailable until shared vault key setup and verified member grants are supported.
        </div>
      )}
      <div className="zk-vault-item-ledger">
        <span>
          <strong>{itemsLoadError ? '—' : itemStats.active}</strong>
          active items
        </span>
        <span>
          <strong>{itemsLoadError ? '—' : itemStats.deleted}</strong>
          deleted in loaded results
        </span>
        <span>
          <strong>{itemStats.visible}</strong>
          matching filters
        </span>
        <Button
          variant="ghost"
          onClick={() => void refreshItems(selectedOrganizationId, selectedVaultId, includeDeletedItems)}
          disabled={isItemsLoading}
        >{isItemsLoading ? <ZeroKeyMark className="h-4 w-4" /> : <RefreshCw size={15} />} Refresh items</Button>
      </div>
      {itemsLoadError && <div className="zk-vault-notice" role="status">
        <CircleAlert size={19} />
        <div>
          <strong>Couldn’t load this collection</strong>
          <p>Refresh items to try again. Any displayed records may be out of date.</p>
        </div>
      </div>}
      <div className="zk-vault-item-browser">


        <section className="zk-vault-item-list" aria-label="Vault items">


          <header>
            <div>
              <p className="zk-vault-eyebrow">COLLECTION</p>
              <h3>Your shared records</h3>
            </div>
            <span>{filteredOrganizationItems.length}</span>
          </header>


          <div className="zk-vault-item-tools">


            <label className="zk-vault-search">
              <Search size={17} aria-hidden="true" />
              <input
                aria-label="Find an item"
                value={itemSearchQuery}
                onChange={event => setItemSearchQuery(event.target.value)}
                placeholder="Find an item…"
              />
            </label>


            <div className="zk-vault-fields">
              <label>
                Type
                <select
                  value={itemTypeFilter}
                  onChange={event => setItemTypeFilter(event.target.value as 'all' | OrganizationItemType)}
                >
                  <option value="all">All types</option>
                  {itemTypes.map(type => <option key={type} value={type}>{itemTypeLabels[type]}</option>)}
                </select>
              </label>
              <label>
                Status
                <select
                  value={itemStatusFilter}
                  onChange={event => setItemStatusFilter(event.target.value as OrganizationItemStatusFilter)}
                >
                  <option value="all">All statuses</option>
                  <option value="active">Active</option>
                  <option value="deleted">Deleted</option>
                </select>
              </label>
            </div>


            <label className="zk-vault-checkbox">
              <input
                type="checkbox"
                checked={includeDeletedItems}
                onChange={event => setIncludeDeletedItems(event.target.checked)}
              />
              Include deleted items
            </label>


            {activeFocus && <div className="zk-vault-active-filter">
              {activeFocus}
              <button type="button" onClick={() => navigateToTab('items')}>Clear filter</button>
            </div>}


          </div>


          <div className="zk-vault-item-rows" aria-busy={isItemsLoading}>
            {isItemsLoading && !organizationItems.length ? <div className="zk-vault-empty" role="status">
              <ZeroKeyMark className="h-8 w-8" />
              <p>Loading shared records…</p>
            </div> : !filteredOrganizationItems.length ? <div className="zk-vault-empty">
              <OrganizationVaultArtwork kind="items" />
              <h3>{itemsLoadError ? 'Records unavailable' : organizationItems.length ? 'No matching items' : 'No items here yet'}</h3>
              <p>{itemsLoadError ? 'Use Refresh items to try again.' : organizationItems.length ? 'Try another search or clear your filters.' : 'Add the first record to this shared collection.'}</p>
              {!!organizationItems.length && <Button
                variant="outline"
                onClick={() => { setItemSearchQuery(''); setItemTypeFilter('all'); setItemStatusFilter('all'); navigateToTab('items'); }}
              >Clear filters</Button>}
            </div> : filteredOrganizationItems.map(item => <button
              type="button"
              className="zk-vault-item-row"
              key={item.id}
              aria-pressed={selectedItemId === item.id}
              onClick={() => setSelectedItemId(item.id)}
            >


              <span className="zk-vault-item-symbol">
                <FileText size={19} aria-hidden="true" />
              </span>
              <span>
                <strong>{item.payload.title || item.payload.username || `${itemTypeLabel(item.type)} item`}</strong>
                <small>{itemTypeLabel(item.type)} · Version {item.itemVersion}</small>
                <time dateTime={item.updatedAt}>{formatDateTime(item.updatedAt)}</time>
              </span>
              {item.deletedAt ? <Trash2 size={15} aria-label="Deleted item" /> : <ArrowRight size={15} aria-hidden="true" />}


            </button>)}
          </div>


        </section>



        <section className="zk-vault-item-editor" aria-label={selectedItem ? 'Edit shared item' : 'Create shared item'}>


          <header>
            <div>
              <p className="zk-vault-eyebrow">{selectedItem ? `VERSION ${selectedItem.itemVersion}` : 'NEW RECORD'}</p>
              <h3>{selectedItem ? selectedItem.payload.title || 'Edit shared item' : 'Add to your collection'}</h3>
              <p>{selectedItem?.deletedAt ? 'This item is deleted. Restore it before making changes.' : 'Keep the details your team needs in one place.'}</p>
            </div>
            <OrganizationVaultArtwork kind="items" />
          </header>


          <form
            className="zk-vault-form"
            onSubmit={event => {
              event.preventDefault();
              if (!canEdit || isItemActionBusy) return;
              if (selectedItem) void handleUpdateItem();
              else void handleCreateItem();
            }}
          >


            <fieldset disabled={isItemActionBusy}>


              <div className="zk-vault-fields">
                <label>
                  Item type
                  <select
                    disabled={!canEdit || !!selectedItem}
                    value={itemFormType}
                    onChange={event => setItemFormType(event.target.value as OrganizationItemType)}
                  >{itemTypes.map(type => <option key={type} value={type}>{itemTypeLabels[type]}</option>)}</select>
                </label>
                <label>
                  Title
                  <Input
                    value={itemFormPayload.title}
                    onChange={event => setItemFormPayload(prev => ({ ...prev, title: event.target.value }))}
                    placeholder="e.g. Team account"
                    readOnly={!canEdit}
                  />
                </label>
              </div>


              <label>
                Username or account ID
                <Input
                  readOnly={!canEdit}
                  value={itemFormPayload.username}
                  onChange={event => setItemFormPayload(prev => ({ ...prev, username: event.target.value }))}
                  autoComplete="off"
                />
              </label>


              <VaultSecretField
                readOnly={!canEdit}
                key={'password-' + selectedItemId}
                label="Password or secret"
                value={itemFormPayload.password}
                onChange={value => setItemFormPayload(prev => ({ ...prev, password: value }))}
              />


              <label>
                Website or service endpoint
                <Input
                  readOnly={!canEdit}
                  value={itemFormPayload.url}
                  onChange={event => setItemFormPayload(prev => ({ ...prev, url: event.target.value }))}
                  placeholder="https://"
                />
              </label>


              <VaultSecretField
                readOnly={!canEdit}
                key={'totp-' + selectedItemId}
                label="Authenticator seed (optional)"
                value={itemFormPayload.totpSeed}
                onChange={value => setItemFormPayload(prev => ({ ...prev, totpSeed: value }))}
              />


              <label>
                Notes
                <textarea
                  readOnly={!canEdit}
                  value={itemFormPayload.notes}
                  onChange={event => setItemFormPayload(prev => ({ ...prev, notes: event.target.value }))}
                  placeholder="Additional context for your team"
                  rows={3}
                />
              </label>


              <div className="zk-vault-actions">
                <Button className="zk-vault-primary" type="submit" disabled={!canEdit || isItemActionBusy}>{isItemActionBusy ? <ZeroKeyMark className="h-4 w-4" /> : selectedItem ? <Check size={16} /> : <Plus size={16} />}{selectedItem ? 'Save changes' : 'Create item'}</Button>
              </div>


            </fieldset>


            {!canWrite && <p className="zk-vault-hint">An active vault with write access is required to change items.</p>}


          </form>


          {selectedItem && <>
            <details className="zk-vault-item-history">
              <summary>
                <OrganizationVaultArtwork kind="history" />
                <span>
                  <strong>Version history</strong>
                  <small>Previously recorded changes</small>
                </span>
                <ChevronDown size={16} />
              </summary>
              <div>
                <Button
                  variant="outline"
                  disabled={isItemVersionsLoading || !selectedItemId}
                  onClick={() => void refreshItemVersions(selectedOrganizationId, selectedItemId)}
                >{isItemVersionsLoading ? <ZeroKeyMark className="h-4 w-4" /> : <RefreshCw size={15} />} Refresh versions</Button>
                {!itemVersions.length ? <p className="zk-vault-hint">{isItemVersionsLoading ? 'Loading versions…' : 'No versions available in the loaded history.'}</p> : <ol className="zk-vault-versions">{itemVersions.map(version => <li key={version.id}>
                  <span>v{version.versionNumber}</span>
                  <div>
                    <strong>{version.payload.title || 'Shared item'}</strong>
                    <time dateTime={version.createdAt}>{formatDateTime(version.createdAt)}</time>
                  </div>
                </li>)}</ol>}
              </div>
            </details>
            <details className="zk-vault-item-manage">
              <summary>
                Move, delete or restore
                <ChevronDown size={16} />
              </summary>
              <div className="zk-vault-form">
                <label>
                  Move to another vault
                  <select
                    value={itemMoveTargetVaultId}
                    onChange={event => setItemMoveTargetVaultId(event.target.value)}
                    disabled={!canEdit}
                  >
                    <option value="">Choose a destination</option>
                    {vaults.filter(vault => vault.status === 'active' && vault.id !== selectedVaultId && vault.permissions.canWrite).map(vault => <option key={vault.id} value={vault.id}>{vault.name}</option>)}
                  </select>
                </label>
                <Button
                  variant="outline"
                  onClick={() => void handleMoveItem()}
                  disabled={isItemActionBusy || !canEdit || !itemMoveTargetVaultId}
                >
                  Move item
                  <ArrowRight size={15} />
                </Button>
                <div className="zk-vault-item-lifecycle">
                  <p>{selectedItem.deletedAt ? 'Restore this record to return it to the active collection.' : 'Deleted items can be viewed with Include deleted items.'}</p>
                  {selectedItem.deletedAt ? <Button variant="outline" disabled={isItemActionBusy || !canWrite} onClick={() => void handleRestoreItem()}>Restore item</Button> : <Button
                    variant="outline"
                    className="zk-vault-danger"
                    disabled={isItemActionBusy || !canWrite}
                    onClick={() => void handleDeleteItem()}
                  >
                    <Trash2 size={15} />
                    Delete item
                  </Button>}
                </div>
              </div>
            </details>
          </>}


        </section>


      </div>
    </>}


  </div>;
}

function VaultSecretField({ label, value, onChange, readOnly }: { label: string; value: string; readOnly: boolean; onChange: (value: string) => void }) {
  const [revealed, setRevealed] = useState(false);
  return <label>
    {label}
    <span className="zk-vault-secret">
      <Input
        readOnly={readOnly}
        type={revealed ? 'text' : 'password'}
        value={value}
        onChange={event => onChange(event.target.value)}
        autoComplete="new-password"
        spellCheck={false}
      />
      <button
        type="button"
        onClick={() => setRevealed(!revealed)}
        aria-label={`${revealed ? 'Hide' : 'Show'} ${label.toLowerCase()}`}
        aria-pressed={revealed}
      >{revealed ? <EyeOff size={17} /> : <Eye size={17} />}</button>
    </span>
  </label>;
}
