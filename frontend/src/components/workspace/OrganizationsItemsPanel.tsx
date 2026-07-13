import type { Dispatch, SetStateAction } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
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
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/10 p-3">
          <p className="text-[11px] uppercase tracking-[0.12em] text-cyan-200">Visible Items</p>
          <p className="mt-1 text-2xl font-bold text-white">{itemStats.visible}</p>
        </div>
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3">
          <p className="text-[11px] uppercase tracking-[0.12em] text-emerald-200">Active Items</p>
          <p className="mt-1 text-2xl font-bold text-white">{itemStats.active}</p>
        </div>
        <div className="rounded-xl border border-rose-500/25 bg-rose-500/10 p-3">
          <p className="text-[11px] uppercase tracking-[0.12em] text-rose-200">Deleted Items</p>
          <p className="mt-1 text-2xl font-bold text-white">{itemStats.deleted}</p>
        </div>
        <div className="rounded-xl border border-violet-500/25 bg-violet-500/10 p-3">
          <p className="text-[11px] uppercase tracking-[0.12em] text-violet-200">Selected Vault</p>
          <p className="mt-1 truncate text-sm font-semibold text-white">{selectedVault?.name || 'Not selected'}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-slate-950/35 p-3">
        <div>
          <p className="text-xs uppercase tracking-[0.14em] text-slate-400">Item Operations</p>
          <p className="mt-1 text-sm font-semibold text-white">Create, update, move, restore, and version-track organization secrets.</p>
          <p className="mt-1 text-xs text-slate-400">Items stay scoped to selected shared vault with encrypted payload and wrapped item keys.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
            onClick={() => navigateToTab('shared-vaults')}
          >
            Back to Vaults
          </Button>
          <Button
            type="button"
            variant="outline"
            className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
            onClick={() => void refreshItems(selectedOrganizationId, selectedVaultId, includeDeletedItems)}
            disabled={isItemsLoading || !selectedOrganizationId || !selectedVaultId}
          >
            {isItemsLoading ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
            Refresh
          </Button>
        </div>
      </div>
      {activeFocus ? (
        <div className="inline-flex items-center gap-2 rounded-lg border border-violet-500/30 bg-violet-500/10 px-3 py-2 text-xs text-violet-100">
          Filter: {activeFocus}
          <button type="button" className="underline underline-offset-2" onClick={() => navigateToTab('items')}>
            Clear
          </button>
        </div>
      ) : null}
      <div className="grid gap-3 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,0.8fr)_minmax(0,0.8fr)_auto]">
        <Input
          value={itemSearchQuery}
          onChange={(event) => setItemSearchQuery(event.target.value)}
          placeholder="Search by title, username, URL, note, or item type"
          className="bg-slate-950/50 border-white/10"
        />
        <select
          value={itemTypeFilter}
          onChange={(event) => setItemTypeFilter(event.target.value as 'all' | OrganizationItemType)}
          className="h-10 rounded-md border border-white/10 bg-slate-950/70 px-3 text-sm text-slate-200"
        >
          <option value="all">All Types</option>
          {itemTypes.map((type) => (
            <option key={type} value={type}>{itemTypeLabels[type]}</option>
          ))}
        </select>
        <select
          value={itemStatusFilter}
          onChange={(event) => setItemStatusFilter(event.target.value as OrganizationItemStatusFilter)}
          className="h-10 rounded-md border border-white/10 bg-slate-950/70 px-3 text-sm text-slate-200"
        >
          <option value="all">All Status</option>
          <option value="active">Active</option>
          <option value="deleted">Deleted</option>
        </select>
        <Button
          type="button"
          variant="outline"
          className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
          onClick={() => void refreshItems(selectedOrganizationId, selectedVaultId, includeDeletedItems)}
          disabled={isItemsLoading || !selectedOrganizationId || !selectedVaultId}
        >
          {isItemsLoading ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
          Sync
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <label className="inline-flex items-center gap-2 text-sm text-slate-300">
          <input
            type="checkbox"
            className="h-4 w-4 accent-cyan-500"
            checked={includeDeletedItems}
            onChange={(event) => setIncludeDeletedItems(event.target.checked)}
          />
          Include deleted items in API result
        </label>
        <p className="text-xs text-slate-400">
          Visible:{itemStats.visible} | Active:{itemStats.active} | Deleted:{itemStats.deleted} | Total:{itemStats.total}
        </p>
      </div>

      {!selectedVault ? (
        <div className="rounded-xl border border-dashed border-white/15 bg-slate-950/30 p-4 text-sm text-slate-400">
          Select a shared vault first, then manage organization-owned items.
        </div>
      ) : itemsAccessBlocked ? (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200">
          Item visibility requires read/write/manage scope on selected vault.
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
          <div className="space-y-3">
            <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-slate-950/75 to-slate-900/45 p-4 space-y-3 shadow-[0_12px_30px_rgba(2,6,23,0.24)]">
              <p className="text-sm font-semibold text-white">
                {selectedItem ? 'Edit Shared Item' : 'Create Shared Item'}
              </p>
              <select
                value={itemFormType}
                onChange={(event) => setItemFormType(event.target.value as OrganizationItemType)}
                className="h-10 rounded-md border border-white/10 bg-slate-950/70 px-3 text-sm text-slate-200"
              >
                {itemTypes.map((type) => (
                  <option key={type} value={type}>{itemTypeLabels[type]}</option>
                ))}
              </select>
              <Input value={itemFormPayload.title} onChange={(event) => setItemFormPayload((prev) => ({ ...prev, title: event.target.value }))} placeholder="Item title" className="bg-slate-950/70 border-white/10" />
              <Input value={itemFormPayload.username} onChange={(event) => setItemFormPayload((prev) => ({ ...prev, username: event.target.value }))} placeholder="Username / account id" className="bg-slate-950/70 border-white/10" />
              <Input value={itemFormPayload.password} onChange={(event) => setItemFormPayload((prev) => ({ ...prev, password: event.target.value }))} placeholder="Password / secret" className="bg-slate-950/70 border-white/10" />
              <Input value={itemFormPayload.url} onChange={(event) => setItemFormPayload((prev) => ({ ...prev, url: event.target.value }))} placeholder="URL / service endpoint" className="bg-slate-950/70 border-white/10" />
              <Input value={itemFormPayload.totpSeed} onChange={(event) => setItemFormPayload((prev) => ({ ...prev, totpSeed: event.target.value }))} placeholder="TOTP seed (optional)" className="bg-slate-950/70 border-white/10" />
              <textarea
                value={itemFormPayload.notes}
                onChange={(event) => setItemFormPayload((prev) => ({ ...prev, notes: event.target.value }))}
                placeholder="Notes / custom context"
                className="min-h-[100px] w-full rounded-md border border-white/10 bg-slate-950/70 px-3 py-2 text-sm text-slate-100 outline-none focus:border-cyan-400"
              />
              <div className="flex flex-wrap gap-2">
                <Button type="button" className="bg-cyan-500 text-black hover:bg-cyan-400" onClick={() => void handleCreateItem()} disabled={isItemActionBusy || !selectedVaultId}>
                  {isItemActionBusy ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
                  Create Item
                </Button>
                <Button type="button" variant="outline" className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900" onClick={() => void handleUpdateItem()} disabled={isItemActionBusy || !selectedItem}>
                  Save Changes
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
                  onClick={() => void handleResetItemForm()}
                  disabled={isItemActionBusy}
                >
                  Reset
                </Button>
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-slate-950/75 to-slate-900/45 p-4 space-y-3 shadow-[0_12px_30px_rgba(2,6,23,0.24)]">
              <p className="text-sm font-semibold text-white">Move Item to Another Vault</p>
              <select
                value={itemMoveTargetVaultId}
                onChange={(event) => setItemMoveTargetVaultId(event.target.value)}
                className="h-10 rounded-md border border-white/10 bg-slate-950/70 px-3 text-sm text-slate-200"
              >
                <option value="">Select target vault</option>
                {vaults
                  .filter((vault) => vault.status === 'active' && vault.id !== selectedVaultId)
                  .map((vault) => (
                    <option key={vault.id} value={vault.id}>{vault.name}</option>
                  ))}
              </select>
              <Button type="button" variant="outline" className="border-cyan-500/40 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20" onClick={() => void handleMoveItem()} disabled={isItemActionBusy || !selectedItem || !itemMoveTargetVaultId}>
                Move Item
              </Button>
            </div>
          </div>

          <div className="space-y-3">
            <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-slate-950/75 to-slate-900/45 p-4 space-y-3 shadow-[0_12px_30px_rgba(2,6,23,0.24)]">
              <p className="text-sm font-semibold text-white">Vault Items</p>
              {filteredOrganizationItems.length === 0 ? (
                <p className="text-sm text-slate-400">
                  {organizationItems.length === 0 ? 'No items in this vault yet.' : 'No items match current filters.'}
                </p>
              ) : (
                <div className="space-y-2 max-h-[320px] overflow-auto pr-1">
                  {filteredOrganizationItems.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedItemId(item.id)}
                      className={`w-full rounded-lg border px-3 py-2 text-left transition ${
                        selectedItemId === item.id
                          ? 'border-cyan-400/60 bg-cyan-500/10'
                          : item.deletedAt
                            ? 'border-rose-500/30 bg-rose-500/10'
                            : 'border-white/10 bg-slate-900/60 hover:border-cyan-400/40'
                      }`}
                    >
                      <p className="text-sm font-semibold text-white truncate">{item.payload.title || item.payload.username || `${item.type} item`}</p>
                      <p className="mt-1 text-xs text-slate-400">
                        type:{item.type} | v{item.itemVersion} | updated:{formatDateTime(item.updatedAt)}
                      </p>
                      {item.deletedAt ? <p className="mt-1 text-xs text-rose-200">deleted:{formatDateTime(item.deletedAt)}</p> : null}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" className="border-rose-500/40 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20" onClick={() => void handleDeleteItem()} disabled={isItemActionBusy || !selectedItem || !!selectedItem?.deletedAt}>
                  Soft Delete
                </Button>
                <Button type="button" variant="outline" className="border-emerald-500/40 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20" onClick={() => void handleRestoreItem()} disabled={isItemActionBusy || !selectedItem || !selectedItem?.deletedAt}>
                  Restore
                </Button>
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-slate-950/75 to-slate-900/45 p-4 space-y-3 shadow-[0_12px_30px_rgba(2,6,23,0.24)]">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm font-semibold text-white">Item Version History</p>
                <Button
                  type="button"
                  variant="outline"
                  className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
                  onClick={() => void refreshItemVersions(selectedOrganizationId, selectedItemId)}
                  disabled={isItemVersionsLoading || !selectedItemId}
                >
                  {isItemVersionsLoading ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
                  Refresh Versions
                </Button>
              </div>
              {!selectedItem ? (
                <p className="text-sm text-slate-400">Select an item to inspect version history.</p>
              ) : itemVersions.length === 0 ? (
                <p className="text-sm text-slate-400">No versions recorded yet.</p>
              ) : (
                <div className="space-y-2 max-h-[220px] overflow-auto pr-1">
                  {itemVersions.map((version) => (
                    <div key={version.id} className="rounded-lg border border-white/10 bg-slate-900/60 px-3 py-2">
                      <p className="text-sm text-white">v{version.versionNumber} | {formatDateTime(version.createdAt)}</p>
                      <p className="mt-1 text-xs text-slate-400 truncate">title:{version.payload.title || 'n/a'} | user:{version.payload.username || 'n/a'}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
