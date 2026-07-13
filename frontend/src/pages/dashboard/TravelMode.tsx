import { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import {
  AlertTriangle,
  Briefcase,
  EyeOff,
  Globe,
  RefreshCw,
  Shield,
  SlidersHorizontal,
  Wallet,
} from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import AboutSection from '@/components/AboutSection';
import { useVaultKey } from '@/contexts/VaultKeyContext';
import { apiUrl } from '@/lib/apiBase';
import { getAuthToken } from '@/lib/authToken';
import { appendLocalActivityEvent } from '@/lib/activityLocal';
import { buildVaultFieldAad, PERSONAL_VAULT_BINDING_ID } from '@/lib/vaultCrypto';
import { readStoredUserProfile } from '@/lib/userProfile';
import {
  clearTravelModeState,
  onTravelModeStateUpdated,
  readTravelModeState,
  writeTravelModeState,
  type TravelModePreset,
  type TravelModeState,
} from '@/lib/travelModeState';

const CARD_META_PREFIX = '__zerokey_card__:';
const IDENTITY_META_PREFIX = '__zerokey_identity__:';
const NOTE_META_PREFIX = '__zerokey_note__:';
const SSH_META_PREFIX = '__zerokey_ssh__:';

const PRESETS: Array<{
  id: TravelModePreset;
  name: string;
  description: string;
}> = [
    {
      id: 'minimal',
      name: 'Minimal',
      description: 'Keep only 3 essential entries visible.',
    },
    {
      id: 'work',
      name: 'Work Focus',
      description: 'Show only work entries, hide personal + finance.',
    },
    {
      id: 'finance',
      name: 'Finance Shield',
      description: 'Hide finance entries and keep other categories visible.',
    },
    {
      id: 'custom',
      name: 'Custom',
      description: 'Manually choose which items stay hidden.',
    },
  ];

type TravelCategory = 'personal' | 'work' | 'finance';

type TravelVaultItem = {
  id: string;
  title: string;
  username: string;
  url: string;
  itemType: string;
  category: TravelCategory;
  updatedAt: string;
  decryptError: boolean;
};

type VaultApiRow = {
  id: string;
  itemType?: string;
  siteEncrypted: string;
  siteNonce: string;
  usernameEncrypted: string;
  usernameNonce: string;
  passwordEncrypted: string;
  passwordNonce: string;
  urlEncrypted?: string | null;
  urlNonce?: string | null;
  itemEncVersion?: number | null;
  updatedAt: string;
};

const TRAVEL_ITEMS_CACHE_TTL_MS = 90 * 1000;
const VAULT_LOCKED_EVENT = 'zerokey:vault-locked';

type TravelItemsCache = {
  ownerEmail: string;
  items: TravelVaultItem[];
  cachedAt: number;
};

let travelItemsRuntimeCache: TravelItemsCache | null = null;
let travelItemsCacheHooksReady = false;

function clearTravelItemsRuntimeCache() {
  travelItemsRuntimeCache = null;
}

function ensureTravelItemsCacheSecurityHooks() {
  if (travelItemsCacheHooksReady || typeof window === 'undefined') return;
  const clear = () => clearTravelItemsRuntimeCache();
  window.addEventListener(VAULT_LOCKED_EVENT, clear as EventListener);
  window.addEventListener('beforeunload', clear as EventListener);
  window.addEventListener('pagehide', clear as EventListener);
  travelItemsCacheHooksReady = true;
}

function inferVaultItemType(fallbackType = 'login', url = ''): string {
  const raw = String(url || '');
  if (raw.startsWith(CARD_META_PREFIX)) return 'card';
  if (raw.startsWith(IDENTITY_META_PREFIX)) return 'identity';
  if (raw.startsWith(NOTE_META_PREFIX)) return 'note';
  if (raw.startsWith(SSH_META_PREFIX)) return 'sshkey';
  return fallbackType || 'login';
}

function normalizeUrl(rawUrl = '') {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  if (/^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function extractDomain(rawUrl = '') {
  const normalized = normalizeUrl(rawUrl);
  if (!normalized) return '';
  try {
    return new URL(normalized).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

function inferTravelCategory(item: { title: string; username: string; itemType: string; url: string }): TravelCategory {
  const context = `${item.title} ${item.username} ${extractDomain(item.url)} ${item.itemType}`.toLowerCase();
  const financeSignals = [
    'bank',
    'finance',
    'credit',
    'debit',
    'card',
    'wallet',
    'crypto',
    'investment',
    'trading',
    'pay',
  ];
  if (financeSignals.some((entry) => context.includes(entry)) || item.itemType === 'card') {
    return 'finance';
  }

  const workSignals = [
    'work',
    'office',
    'company',
    'corp',
    'vpn',
    'github',
    'gitlab',
    'jira',
    'slack',
    'notion',
    'aws',
    'azure',
  ];
  if (workSignals.some((entry) => context.includes(entry))) {
    return 'work';
  }

  return 'personal';
}

function normalizeHiddenIdsForItems(hiddenIds: string[], items: TravelVaultItem[]): string[] {
  const validIds = new Set(items.map((item) => item.id));
  const unique = new Set<string>();
  hiddenIds.forEach((id) => {
    const safe = String(id || '').trim();
    if (!safe || !validIds.has(safe)) return;
    unique.add(safe);
  });
  return Array.from(unique);
}

function buildPresetHiddenIds(preset: TravelModePreset, items: TravelVaultItem[], draftHiddenIds: string[]): string[] {
  const allIds = items.map((item) => item.id);
  if (preset === 'custom') {
    return normalizeHiddenIdsForItems(draftHiddenIds, items);
  }

  if (preset === 'finance') {
    return items.filter((item) => item.category === 'finance').map((item) => item.id);
  }

  if (preset === 'work') {
    return items.filter((item) => item.category !== 'work').map((item) => item.id);
  }

  const sorted = [...items].sort((a, b) => (
    new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  ));
  const essentialKeywords = ['gmail', 'google', 'outlook', 'proton', 'vpn', 'auth', 'github', 'microsoft'];
  const keep = new Set<string>();

  for (const item of sorted) {
    const context = `${item.title} ${item.username} ${extractDomain(item.url)}`.toLowerCase();
    if (essentialKeywords.some((keyword) => context.includes(keyword))) {
      keep.add(item.id);
    }
    if (keep.size >= 3) break;
  }

  for (const item of sorted) {
    if (keep.size >= 3) break;
    keep.add(item.id);
  }

  return allIds.filter((id) => !keep.has(id));
}

function normalizeItemEncVersion(value: unknown): number {
  return Number.isInteger(value) && Number(value) > 0 ? Number(value) : 1;
}

function buildItemFieldAad(item: VaultApiRow, fieldName: string): string | null {
  const itemId = String(item.id || '').trim();
  if (!itemId) return null;
  const itemEncVersion = normalizeItemEncVersion(item.itemEncVersion);
  if (itemEncVersion < 2) return null;
  return buildVaultFieldAad({
    vaultId: PERSONAL_VAULT_BINDING_ID,
    itemId,
    itemType: String(item.itemType || 'login') || 'login',
    fieldName,
    encryptionVersion: itemEncVersion,
  });
}

function getAuthConfig() {
  const token = getAuthToken();
  if (!token) return null;
  return {
    };
}

function areStringArraysEqual(a: string[], b: string[]) {
  if (a.length !== b.length) return false;
  const left = [...a].sort();
  const right = [...b].sort();
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

function getCacheOwnerEmail() {
  return String(readStoredUserProfile().email || '').trim().toLowerCase();
}

function readTravelItemsCache(): TravelVaultItem[] {
  ensureTravelItemsCacheSecurityHooks();
  const ownerEmail = getCacheOwnerEmail();
  if (!travelItemsRuntimeCache) return [];
  if (!ownerEmail || travelItemsRuntimeCache.ownerEmail !== ownerEmail) return [];
  if (Date.now() - travelItemsRuntimeCache.cachedAt > TRAVEL_ITEMS_CACHE_TTL_MS) return [];
  return travelItemsRuntimeCache.items;
}

function writeTravelItemsCache(items: TravelVaultItem[]) {
  ensureTravelItemsCacheSecurityHooks();
  const ownerEmail = getCacheOwnerEmail();
  if (!ownerEmail) return;
  travelItemsRuntimeCache = {
    ownerEmail,
    items,
    cachedAt: Date.now(),
  };
}

export default function TravelMode() {
  const { isUnlocked, decryptItemSecret } = useVaultKey();
  const [travelItems, setTravelItems] = useState<TravelVaultItem[]>(() => readTravelItemsCache());
  const [isLoading, setIsLoading] = useState(() => readTravelItemsCache().length === 0);
  const [isSaving, setIsSaving] = useState(false);
  const [showNotice, setShowNotice] = useState(true);

  const [storedState, setStoredState] = useState<TravelModeState>(() => readTravelModeState());
  const [selectedPreset, setSelectedPreset] = useState<TravelModePreset | null>(() => readTravelModeState().preset);
  const [draftHiddenIds, setDraftHiddenIds] = useState<string[]>(() => readTravelModeState().hiddenItemIds);

  const loadItems = useCallback(async (silent = false): Promise<{ ok: boolean; count: number }> => {
    if (!isUnlocked) {
      clearTravelItemsRuntimeCache();
      setTravelItems([]);
      setIsLoading(false);
      return { ok: false, count: 0 };
    }

    const authConfig = getAuthConfig();
    if (!authConfig) {
      setTravelItems([]);
      setIsLoading(false);
      return { ok: false, count: 0 };
    }

    if (!silent) {
      setIsLoading(true);
    }

    try {
      const res = await axios.get(apiUrl('/api/vault'), {
        ...authConfig,
        timeout: 15000,
      });

      const rows = Array.isArray(res.data) ? (res.data as VaultApiRow[]) : [];
      const mapped = await Promise.all(
        rows.map(async (item, index): Promise<TravelVaultItem | null> => {
          try {
            const aadFor = (fieldName: string) => buildItemFieldAad(item, fieldName);
            const [title, username, url] = await Promise.all([
              decryptItemSecret(item, item.siteEncrypted, item.siteNonce, aadFor('siteEncrypted')),
              decryptItemSecret(item, item.usernameEncrypted, item.usernameNonce, aadFor('usernameEncrypted')),
              item.urlEncrypted && item.urlNonce
                ? decryptItemSecret(item, item.urlEncrypted, item.urlNonce, aadFor('urlEncrypted'))
                : Promise.resolve(''),
            ]);

            const itemType = inferVaultItemType(item.itemType || 'login', url);
            const safeTitle = String(title || '').trim() || `${itemType} item #${index + 1}`;
            const safeUsername = String(username || '').trim();
            const safeUrl = String(url || '').trim();
            const category = inferTravelCategory({
              title: safeTitle,
              username: safeUsername,
              itemType,
              url: safeUrl,
            });

            return {
              id: String(item.id),
              title: safeTitle,
              username: safeUsername,
              url: safeUrl,
              itemType,
              category,
              updatedAt: item.updatedAt || new Date(0).toISOString(),
              decryptError: false,
            };
          } catch {
            return null;
          }
        }),
      );

      const decrypted = mapped
        .filter((entry): entry is TravelVaultItem => Boolean(entry))
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

      writeTravelItemsCache(decrypted);
      setTravelItems(decrypted);
      setDraftHiddenIds((prev) => normalizeHiddenIdsForItems(prev, decrypted));
      return { ok: true, count: decrypted.length };
    } catch {
      if (!silent) {
        toast.error('Unable to load vault items for Travel Mode.');
      }
      return { ok: false, count: 0 };
    } finally {
      setIsLoading(false);
    }
  }, [decryptItemSecret, isUnlocked]);

  useEffect(() => {
    const cachedItems = readTravelItemsCache();
    if (cachedItems.length > 0) {
      setTravelItems(cachedItems);
      setDraftHiddenIds((prev) => normalizeHiddenIdsForItems(prev, cachedItems));
      setIsLoading(false);
      void loadItems(true);
      return;
    }
    void loadItems(false);
  }, [loadItems]);

  useEffect(() => onTravelModeStateUpdated((nextState) => {
    setStoredState(nextState);
    setSelectedPreset(nextState.preset);
    setDraftHiddenIds(nextState.hiddenItemIds);
  }), []);

  const previewHiddenIds = useMemo(() => {
    if (!selectedPreset) return normalizeHiddenIdsForItems(draftHiddenIds, travelItems);
    return buildPresetHiddenIds(selectedPreset, travelItems, draftHiddenIds);
  }, [draftHiddenIds, selectedPreset, travelItems]);

  const previewHiddenSet = useMemo(() => new Set(previewHiddenIds), [previewHiddenIds]);
  const visibleCount = travelItems.length - previewHiddenIds.length;
  const financeCount = travelItems.filter((item) => item.category === 'finance').length;
  const workCount = travelItems.filter((item) => item.category === 'work').length;

  const hasPendingChanges = useMemo(() => (
    storedState.enabled && (
      storedState.preset !== selectedPreset
      || !areStringArraysEqual(storedState.hiddenItemIds, previewHiddenIds)
    )
  ), [previewHiddenIds, selectedPreset, storedState.enabled, storedState.hiddenItemIds, storedState.preset]);

  const persistTravelModeState = useCallback((enabled: boolean) => {
    if (enabled && !selectedPreset) {
      toast.error('Select a preset before activating Travel Mode.');
      return false;
    }

    if (!enabled) {
      const cleared = clearTravelModeState();
      setStoredState(cleared);
      setSelectedPreset(null);
      setDraftHiddenIds([]);
      appendLocalActivityEvent({
        category: 'security',
        action: 'travel_mode_disabled',
        status: 'success',
        targetType: 'travel_mode',
        targetLabel: 'Travel Mode',
        metadata: {
          preset: storedState.preset,
          hiddenCount: storedState.hiddenItemIds.length,
        },
      });
      toast.success('Travel Mode disabled. Full vault visibility restored.');
      return true;
    }

    const nextHidden = normalizeHiddenIdsForItems(previewHiddenIds, travelItems);
    const nextState = writeTravelModeState({
      enabled: true,
      preset: selectedPreset,
      hiddenItemIds: nextHidden,
      updatedAt: new Date().toISOString(),
    });
    setStoredState(nextState);
    setDraftHiddenIds(nextHidden);
    const action = storedState.enabled ? 'travel_mode_updated' : 'travel_mode_enabled';
    appendLocalActivityEvent({
      category: 'security',
      action,
      status: nextHidden.length > 0 ? 'warning' : 'info',
      targetType: 'travel_mode',
      targetLabel: selectedPreset || 'Travel Mode',
      metadata: {
        previousPreset: storedState.preset,
        preset: selectedPreset,
        previousHiddenCount: storedState.hiddenItemIds.length,
        hiddenCount: nextHidden.length,
      },
    });
    toast.success(`Travel Mode active. ${nextHidden.length} item(s) now hidden.`);
    return true;
  }, [previewHiddenIds, selectedPreset, storedState.enabled, storedState.hiddenItemIds, storedState.preset, travelItems]);

  const toggleTravelMode = async (checked: boolean) => {
    if (isSaving) return;
    setIsSaving(true);
    try {
      persistTravelModeState(checked);
    } finally {
      setIsSaving(false);
    }
  };

  const handlePresetSelect = (preset: TravelModePreset) => {
    setSelectedPreset(preset);
    if (preset !== 'custom') {
      setDraftHiddenIds(buildPresetHiddenIds(preset, travelItems, draftHiddenIds));
    }
    appendLocalActivityEvent({
      category: 'security',
      action: 'travel_mode_preset_selected',
      status: 'info',
      targetType: 'travel_mode',
      targetLabel: preset,
      metadata: {
        enabled: storedState.enabled,
      },
    });
  };

  const toggleCustomItem = (itemId: string) => {
    if (selectedPreset !== 'custom') {
      toast.info('Switch to Custom preset to manually choose hidden items.');
      return;
    }
    const currentlyHidden = previewHiddenSet.has(itemId);
    const nextHiddenIds = currentlyHidden
      ? draftHiddenIds.filter((value) => value !== itemId)
      : [...draftHiddenIds, itemId];
    setDraftHiddenIds(nextHiddenIds);

    const affectedItem = travelItems.find((item) => item.id === itemId);
    appendLocalActivityEvent({
      category: 'security',
      action: currentlyHidden ? 'travel_mode_item_visible' : 'travel_mode_item_hidden',
      status: 'info',
      targetType: 'travel_mode',
      targetLabel: affectedItem?.title || 'Travel Mode item',
      metadata: {
        itemId,
        itemType: affectedItem?.itemType || 'unknown',
        itemCategory: affectedItem?.category || 'unknown',
        preset: selectedPreset,
        hiddenPreviewCount: nextHiddenIds.length,
      },
    });
  };

  const handleRefresh = async () => {
    const result = await loadItems(true);
    if (result.ok) {
      toast.success('Travel Mode items refreshed.');
      appendLocalActivityEvent({
        category: 'security',
        action: 'travel_mode_refreshed',
        status: 'success',
        targetType: 'travel_mode',
        targetLabel: 'Travel Mode',
        metadata: {
          itemCount: result.count,
          enabled: storedState.enabled,
          preset: selectedPreset,
        },
      });
      return;
    }

    toast.error('Unable to refresh Travel Mode right now.');
    appendLocalActivityEvent({
      category: 'security',
      action: 'travel_mode_refresh_failed',
      status: 'failed',
      targetType: 'travel_mode',
      targetLabel: 'Travel Mode',
      metadata: {
        enabled: storedState.enabled,
        preset: selectedPreset,
      },
    });
  };

  return (
    <div className="space-y-8 max-w-7xl mx-auto pb-10">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 px-2">
        <div>
          <h1 className="text-[30px] font-black text-white tracking-tight">
            Travel Mode
          </h1>
          <p className="text-slate-400 mt-2 text-[13px] max-w-2xl">
            Hide sensitive vault entries while traveling. This page now uses live vault data instead of mock records.
          </p>
        </div>

        <div className="flex items-center gap-4 rounded-2xl border border-white/10 bg-[#121826]/70 px-5 py-3">
          <span className={`text-[11px] font-black uppercase tracking-widest ${storedState.enabled ? 'text-indigo-300' : 'text-slate-400'}`}>
            {storedState.enabled ? 'Active' : 'Inactive'}
          </span>
          <Switch
            checked={storedState.enabled}
            onCheckedChange={(checked) => void toggleTravelMode(checked)}
            disabled={isSaving || isLoading || travelItems.length === 0}
            className="data-[state=checked]:bg-indigo-600"
          />
        </div>
      </div>

      {showNotice && (
        <div className="rounded-2xl border border-amber-500/25 bg-amber-500/10 p-5 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-300 mt-0.5" />
          <div className="flex-1">
            <p className="text-amber-200 font-semibold text-sm">Travel Mode summary</p>
            <p className="text-amber-100/80 text-[13px] mt-1">
              Enable this mode before travel to reduce on-screen exposure of sensitive credentials.
              Hidden entries are not deleted; they are just filtered out from normal vault view.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowNotice(false)}
            className="text-[10px] font-bold uppercase tracking-widest text-amber-200 border border-amber-400/30 rounded-lg px-3 py-1.5 hover:bg-amber-500/20"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-white/10 bg-[#121826]/70 p-4 group hover:-translate-y-1 hover:shadow-lg hover:border-white/20 transition-all duration-300">
          <p className="text-[10px] uppercase tracking-widest text-slate-500 font-bold">Vault Items</p>
          <p className="text-2xl text-white font-black mt-1">{travelItems.length}</p>
        </div>
        <div className="rounded-2xl border border-indigo-500/20 bg-indigo-500/10 p-4 group hover:-translate-y-1 hover:shadow-lg hover:border-indigo-500/40 transition-all duration-300">
          <p className="text-[10px] uppercase tracking-widest text-indigo-200/80 font-bold">Hidden (Preview)</p>
          <p className="text-2xl text-indigo-200 font-black mt-1">{previewHiddenIds.length}</p>
        </div>
        <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/10 p-4 group hover:-translate-y-1 hover:shadow-lg hover:border-emerald-500/40 transition-all duration-300">
          <p className="text-[10px] uppercase tracking-widest text-emerald-200/80 font-bold">Visible (Preview)</p>
          <p className="text-2xl text-emerald-200 font-black mt-1">{visibleCount}</p>
        </div>
        <div className="rounded-2xl border border-cyan-500/20 bg-cyan-500/10 p-4 group hover:-translate-y-1 hover:shadow-lg hover:border-cyan-500/40 transition-all duration-300">
          <p className="text-[10px] uppercase tracking-widest text-cyan-200/80 font-bold">Current Preset</p>
          <p className="text-sm text-cyan-100 font-bold mt-2 uppercase">{selectedPreset || 'none'}</p>
        </div>
      </div>

      <div className="rounded-3xl border border-white/10 bg-[#101726]/70 p-6 space-y-4 group hover:-translate-y-1 hover:shadow-xl hover:border-white/20 transition-all duration-500">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-black uppercase tracking-[0.2em] text-slate-300 flex items-center gap-2">
            <Shield className="w-4 h-4 text-indigo-300" />
            Presets
          </h2>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleRefresh()}
              disabled={isLoading}
              className="border-white/15 bg-black/20 hover:bg-white/10"
            >
              <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${isLoading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
            {storedState.enabled && hasPendingChanges && (
              <Button
                size="sm"
                onClick={() => void toggleTravelMode(true)}
                disabled={isSaving}
                className="bg-indigo-600 hover:bg-indigo-500 text-white"
              >
                Apply Active Changes
              </Button>
            )}
          </div>
        </div>

        <div className="grid md:grid-cols-4 gap-3">
          {PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => handlePresetSelect(preset.id)}
              className={`rounded-2xl border p-4 text-left transition-all ${selectedPreset === preset.id
                  ? 'border-indigo-500/35 bg-indigo-500/10'
                  : 'border-white/10 bg-white/[0.02] hover:bg-white/[0.05]'
                }`}
            >
              <p className="text-sm font-bold text-white">{preset.name}</p>
              <p className="text-xs text-slate-400 mt-1 leading-relaxed">{preset.description}</p>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-2.5 py-1">
            <Briefcase className="w-3.5 h-3.5 text-cyan-300" /> Work: {workCount}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-2.5 py-1">
            <Wallet className="w-3.5 h-3.5 text-rose-300" /> Finance: {financeCount}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-2.5 py-1">
            <Globe className="w-3.5 h-3.5 text-emerald-300" /> Personal: {travelItems.length - workCount - financeCount}
          </span>
        </div>
      </div>

      <div className="rounded-3xl border border-white/10 bg-[#0f1624]/70 overflow-hidden group hover:-translate-y-1 hover:shadow-xl hover:border-white/20 transition-all duration-500">
        <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between">
          <h2 className="text-sm font-black uppercase tracking-[0.2em] text-slate-300 flex items-center gap-2">
            <EyeOff className="w-4 h-4 text-indigo-300" />
            Vault Visibility Matrix
          </h2>
          {selectedPreset !== 'custom' && (
            <span className="text-[10px] uppercase tracking-widest text-slate-500">
              Select `Custom` to manually toggle
            </span>
          )}
        </div>

        {isLoading ? (
          <div className="p-8 text-center text-slate-400 text-sm">
            <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2" />
            Loading vault entries...
          </div>
        ) : travelItems.length === 0 ? (
          <div className="p-8 text-center text-slate-400 text-sm">
            No vault items found. Add entries in Vault to configure Travel Mode.
          </div>
        ) : (
          <div className="grid md:grid-cols-2 gap-3 p-4">
            {travelItems.map((item) => {
              const hidden = previewHiddenSet.has(item.id);
              return (
                <div
                  key={item.id}
                  className={`rounded-2xl border p-4 flex items-center justify-between gap-3 ${hidden
                      ? 'border-rose-500/25 bg-rose-500/10'
                      : 'border-emerald-500/20 bg-emerald-500/10'
                    }`}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white truncate">{item.title}</p>
                    <p className="text-xs text-slate-400 truncate">{item.username || 'No username'}</p>
                    <p className="text-[10px] uppercase tracking-widest mt-1 text-slate-500">
                      {item.category} · {item.itemType}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className={`text-[10px] font-bold uppercase tracking-wider ${hidden ? 'text-rose-300' : 'text-emerald-300'}`}>
                      {hidden ? 'Hidden' : 'Visible'}
                    </span>
                    <Switch
                      checked={!hidden}
                      onCheckedChange={() => toggleCustomItem(item.id)}
                      disabled={selectedPreset !== 'custom'}
                      className="data-[state=checked]:bg-emerald-500"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-cyan-500/20 bg-cyan-500/10 p-4 text-cyan-100 text-sm">
        <p className="font-semibold mb-1 flex items-center gap-2">
          <SlidersHorizontal className="w-4 h-4" />
          Active state
        </p>
        <p>
          {storedState.enabled
            ? `Travel Mode is active with preset "${storedState.preset || 'unknown'}". Hidden entries in effect: ${storedState.hiddenItemIds.length}.`
            : 'Travel Mode is currently disabled.'}
        </p>
      </div>

      <AboutSection
        title="About Travel Mode"
        description="Hide selected credentials temporarily while traveling."
        bullets={[
          'Uses live decrypted vault inventory from your account.',
          'Supports preset-based or custom hidden item selection.',
          'Hidden items are restored instantly when mode is disabled.',
        ]}
      />
    </div>
  );
}


