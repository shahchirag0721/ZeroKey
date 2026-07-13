export type TravelModePreset = 'minimal' | 'work' | 'finance' | 'custom';

export type TravelModeState = {
  enabled: boolean;
  preset: TravelModePreset | null;
  hiddenItemIds: string[];
  updatedAt: string;
};

const STORAGE_KEY = 'zerokey_travel_mode_state_v1';
const TRAVEL_MODE_EVENT = 'zerokey:travel-mode-updated';
const MAX_HIDDEN_ITEMS = 5000;

const DEFAULT_STATE: TravelModeState = {
  enabled: false,
  preset: null,
  hiddenItemIds: [],
  updatedAt: new Date(0).toISOString(),
};

function isPreset(value: unknown): value is TravelModePreset {
  return value === 'minimal' || value === 'work' || value === 'finance' || value === 'custom';
}

function normalizeIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const unique = new Set<string>();
  for (const entry of value) {
    const id = String(entry || '').trim();
    if (!id) continue;
    unique.add(id);
    if (unique.size >= MAX_HIDDEN_ITEMS) break;
  }
  return Array.from(unique);
}

function sanitizeState(value: unknown): TravelModeState {
  if (!value || typeof value !== 'object') {
    return { ...DEFAULT_STATE };
  }

  const raw = value as Partial<TravelModeState>;
  return {
    enabled: Boolean(raw.enabled),
    preset: isPreset(raw.preset) ? raw.preset : null,
    hiddenItemIds: normalizeIds(raw.hiddenItemIds),
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt.trim().length > 0
      ? raw.updatedAt
      : new Date().toISOString(),
  };
}

function emitStateChange(state: TravelModeState) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<TravelModeState>(TRAVEL_MODE_EVENT, { detail: state }));
}

export function readTravelModeState(): TravelModeState {
  if (typeof window === 'undefined') return { ...DEFAULT_STATE };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_STATE };
    return sanitizeState(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_STATE };
  }
}

export function writeTravelModeState(nextState: TravelModeState): TravelModeState {
  const safeState = sanitizeState(nextState);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(safeState));
    } catch {
      // Ignore storage restrictions.
    }
    emitStateChange(safeState);
  }
  return safeState;
}

export function clearTravelModeState(): TravelModeState {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage restrictions.
    }
    emitStateChange({ ...DEFAULT_STATE });
  }
  return { ...DEFAULT_STATE };
}

export function getTravelModeHiddenIdSet(state?: TravelModeState): Set<string> {
  const source = state || readTravelModeState();
  if (!source.enabled) return new Set();
  return new Set(source.hiddenItemIds);
}

export function onTravelModeStateUpdated(
  callback: (state: TravelModeState) => void,
): () => void {
  if (typeof window === 'undefined') return () => undefined;

  const onCustom = (event: Event) => {
    const customEvent = event as CustomEvent<TravelModeState>;
    callback(sanitizeState(customEvent.detail));
  };

  const onStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY) return;
    callback(readTravelModeState());
  };

  window.addEventListener(TRAVEL_MODE_EVENT, onCustom as EventListener);
  window.addEventListener('storage', onStorage);

  return () => {
    window.removeEventListener(TRAVEL_MODE_EVENT, onCustom as EventListener);
    window.removeEventListener('storage', onStorage);
  };
}
