export type GeneratedItemType = 'password' | 'passphrase' | 'username';

export type GeneratorHistoryItem = {
  id: string;
  itemType: GeneratedItemType;
  createdAt: string;
  value: string;
};

type EncryptedValue = { ciphertext: string; nonce: string };
type Encrypt = (value: string, additionalData: string) => Promise<EncryptedValue>;
type Decrypt = (ciphertext: string, nonce: string, additionalData: string) => Promise<string>;

const HISTORY_PREFIX = 'zerokey_generator_history_v2:';
const LEGACY_HISTORY_KEY = 'zerokey_generator_history_v1';
export const GENERATOR_HISTORY_UPDATED_EVENT = 'zerokey:generator-history-updated';

function localDayPrefix(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${HISTORY_PREFIX}${year}-${month}-${day}:`;
}

function getHistoryStorageKeys() {
  return Object.keys(localStorage).filter(key => key.startsWith(HISTORY_PREFIX));
}

export function isGeneratorHistoryStorageEvent(event: StorageEvent) {
  return event.key === null || event.key.startsWith(HISTORY_PREFIX);
}

export function watchGeneratorHistoryExpiry() {
  let timer: number | undefined;
  let dayPrefix = localDayPrefix();

  function refresh() {
    const now = new Date();
    const currentPrefix = localDayPrefix(now);
    let changed = currentPrefix !== dayPrefix;
    dayPrefix = currentPrefix;
    try {
      // The old format cannot restore values and may contain legacy plaintext.
      localStorage.removeItem(LEGACY_HISTORY_KEY);
      for (const key of getHistoryStorageKeys()) {
        if (!key.startsWith(currentPrefix)) {
          localStorage.removeItem(key);
          changed = true;
        }
      }
    } catch {
      // Generator reports storage errors when the user opens or saves history.
    }
    if (changed) window.dispatchEvent(new Event(GENERATOR_HISTORY_UPDATED_EVENT));

    window.clearTimeout(timer);
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    timer = window.setTimeout(refresh, midnight.getTime() - now.getTime());
  }

  refresh();
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('pageshow', refresh);
  return () => {
    window.clearTimeout(timer);
    document.removeEventListener('visibilitychange', refresh);
    window.removeEventListener('pageshow', refresh);
  };
}

export async function saveGeneratorHistory(item: GeneratorHistoryItem, encrypt: Encrypt) {
  const { id, itemType, createdAt, value } = item;
  const prefix = localDayPrefix(new Date(createdAt));
  const key = prefix + id;
  // Each record is independent so writes from other tabs cannot overwrite the list.
  // Bind the envelope to its purpose, date and ID using the storage key as AES-GCM AAD.
  const { ciphertext, nonce } = await encrypt(JSON.stringify({ itemType, createdAt, value }), key);
  if (prefix !== localDayPrefix()) return;
  localStorage.setItem(key, JSON.stringify({ ciphertext, nonce }));
  window.dispatchEvent(new Event(GENERATOR_HISTORY_UPDATED_EVENT));
}

export async function readGeneratorHistory(decrypt: Decrypt): Promise<GeneratorHistoryItem[]> {
  const prefix = localDayPrefix();
  const keys = getHistoryStorageKeys().filter(key => key.startsWith(prefix));
  const items = await Promise.all(keys.map(async key => {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    try {
      const envelope = JSON.parse(raw);
      if (typeof envelope?.ciphertext !== 'string' || typeof envelope.nonce !== 'string') return null;
      const record = JSON.parse(await decrypt(envelope.ciphertext, envelope.nonce, key));
      if (
        (record?.itemType !== 'password' && record?.itemType !== 'passphrase' && record?.itemType !== 'username') ||
        typeof record.createdAt !== 'string' || localDayPrefix(new Date(record.createdAt)) !== prefix ||
        typeof record.value !== 'string' || !record.value
      ) return null;
      return { id: key.slice(prefix.length), itemType: record.itemType, createdAt: record.createdAt, value: record.value } satisfies GeneratorHistoryItem;
    } catch {
      // Unreadable envelopes can belong to a different vault on this browser.
      return null;
    }
  }));
  if (prefix !== localDayPrefix()) return [];
  return items.filter(item => item !== null).sort((first, second) => second.createdAt.localeCompare(first.createdAt));
}
