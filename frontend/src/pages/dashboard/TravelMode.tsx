import TravelWorkspace, { type TravelVaultItem } from '@/components/workspace/TravelWorkspace';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { toast } from 'sonner';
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

function inferTravelCategory(item: { title: string; username: string; itemType: string; url: string }): TravelVaultItem['category'] {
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
  const [hasLoaded, setHasLoaded] = useState(() => readTravelItemsCache().length > 0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const loadVersion = useRef(0);

  const [storedState, setStoredState] = useState<TravelModeState>(() => readTravelModeState());
  const [selectedPreset, setSelectedPreset] = useState<TravelModePreset | null>(() => readTravelModeState().preset);
  const [draftHiddenIds, setDraftHiddenIds] = useState<string[]>(() => readTravelModeState().hiddenItemIds);

  const loadItems = useCallback(async (silent = false): Promise<{ ok: boolean; count: number }> => {
    const requestVersion = ++loadVersion.current;
    if (!isUnlocked) {
      clearTravelItemsRuntimeCache();
      setHasLoaded(false);
      setLoadError(null);
      setTravelItems([]);
      setIsLoading(false);
      return { ok: false, count: 0 };
    }

    const authConfig = getAuthConfig();
    if (!authConfig) {
      setHasLoaded(false);
      setLoadError('Your session is unavailable. Sign in again to load your items.');
      setTravelItems([]);
      setIsLoading(false);
      return { ok: false, count: 0 };
    }

    setIsLoading(true);
    setLoadError(null);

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

      if (requestVersion !== loadVersion.current) return { ok: false, count: 0 };
      setHasLoaded(true);
      setLoadError(null);
      writeTravelItemsCache(decrypted);
      setTravelItems(decrypted);
      setDraftHiddenIds((prev) => normalizeHiddenIdsForItems(prev, decrypted));
      return { ok: true, count: decrypted.length };
    } catch {
      if (requestVersion !== loadVersion.current) return { ok: false, count: 0 };
      setLoadError('Unable to load your vault inventory. Your applied Travel Mode settings have not changed.');
      if (!silent) {
        toast.error('Unable to load vault items for Travel Mode.');
      }
      return { ok: false, count: 0 };
    } finally {
      if (requestVersion === loadVersion.current) setIsLoading(false);
    }
  }, [decryptItemSecret, isUnlocked]);

  const invalidatePendingLoads = useCallback(() => { loadVersion.current++; }, []);

  useEffect(() => {
    const cachedItems = readTravelItemsCache();
    if (cachedItems.length > 0) {
      setTravelItems(cachedItems);
      setDraftHiddenIds((prev) => normalizeHiddenIdsForItems(prev, cachedItems));
      setIsLoading(false);
      void loadItems(true);
      return invalidatePendingLoads;
    }
    void loadItems(false);
    return invalidatePendingLoads;
  }, [loadItems, invalidatePendingLoads]);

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

  return <TravelWorkspace
    isUnlocked={isUnlocked} isLoading={isLoading} isSaving={isSaving}
    hasLoaded={hasLoaded} loadError={loadError} items={travelItems}
    selectedPreset={selectedPreset} hiddenIds={previewHiddenIds}
    storedState={storedState} hasPendingChanges={hasPendingChanges}
    onPreset={handlePresetSelect} onToggleItem={toggleCustomItem}
    onToggle={enabled => { void toggleTravelMode(enabled); }}
    onRefresh={() => { void handleRefresh(); }}
  />;
}


