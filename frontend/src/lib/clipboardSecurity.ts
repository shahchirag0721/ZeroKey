import { readSecurityPreferences } from '@/lib/securityPreferences';

export const CLIPBOARD_WARNING_EVENT = 'zerokey:clipboard-warning';

const PURGED_PLACEHOLDER_PREFIX = 'ZEROKEY_CLIPBOARD_CLEARED_';
const DEFAULT_PURGE_DELAY_MS = 30 * 1000;
const WARNING_THROTTLE_MS = 15 * 1000;
let purgeTimerId: number | null = null;
let purgeSequence = 0;
let deferredPurgeSequence: number | null = null;
let removeDeferredPurgeListeners: (() => void) | null = null;
let clipboardPasteGuardInstalled = false;
let trackedSensitiveClipboardText = '';
let trackedSensitiveClipboardExpiresAt = 0;
const lastWarningAtByCode: Partial<Record<ClipboardWarningCode, number>> = {};

type ClipboardWarningCode =
  | 'user_activation_required'
  | 'clipboard_permission_failed'
  | 'clipboard_copy_failed'
  | 'clipboard_verify_failed'
  | 'clipboard_purge_failed';

function emitClipboardWarning(code: ClipboardWarningCode, message: string) {
  if (typeof window === 'undefined') return;
  const now = Date.now();
  const last = Number(lastWarningAtByCode[code] || 0);
  if (now - last < WARNING_THROTTLE_MS) return;
  lastWarningAtByCode[code] = now;
  window.dispatchEvent(
    new CustomEvent(CLIPBOARD_WARNING_EVENT, {
      detail: { code, message },
    })
  );
}

function readClipboardPurgeDelayMs() {
  const seconds = Number(readSecurityPreferences().clipboardClearSeconds);
  if (seconds === 10 || seconds === 30 || seconds === 60) {
    return seconds * 1000;
  }
  return DEFAULT_PURGE_DELAY_MS;
}

function buildPurgePlaceholderText() {
  return `${PURGED_PLACEHOLDER_PREFIX}${Date.now()}`;
}

function fallbackCopy(text: string): boolean {
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const copied = document.execCommand('copy');
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}

function cancelScheduledClipboardPurge() {
  if (purgeTimerId !== null) {
    window.clearTimeout(purgeTimerId);
    purgeTimerId = null;
  }
  if (removeDeferredPurgeListeners) {
    removeDeferredPurgeListeners();
    removeDeferredPurgeListeners = null;
  }
  deferredPurgeSequence = null;
}

function clearTrackedSensitiveClipboardText() {
  trackedSensitiveClipboardText = '';
  trackedSensitiveClipboardExpiresAt = 0;
}

function trackSensitiveClipboardText(text: string, delayMs: number) {
  trackedSensitiveClipboardText = text;
  trackedSensitiveClipboardExpiresAt = Date.now() + delayMs;
}

function hasActiveUserGesture() {
  if (typeof navigator === 'undefined') return true;
  const activation = (navigator as Navigator & { userActivation?: { isActive?: boolean } }).userActivation;
  if (!activation || typeof activation.isActive !== 'boolean') return true;
  return activation.isActive;
}

async function readClipboardTextForSafePurge(): Promise<{ ok: boolean; value: string; reason: 'unsupported' | 'permission' | null }> {
  if (typeof navigator === 'undefined') {
    return { ok: false, value: '', reason: 'unsupported' };
  }
  if (!navigator.clipboard?.readText) {
    emitClipboardWarning(
      'clipboard_verify_failed',
      'Clipboard read verification is unavailable in this browser. Automatic secret purge cannot be verified safely.'
    );
    return { ok: false, value: '', reason: 'unsupported' };
  }
  try {
    const value = await navigator.clipboard.readText();
    return { ok: true, value: String(value || ''), reason: null };
  } catch {
    emitClipboardWarning(
      'clipboard_verify_failed',
      'Clipboard verify permission unavailable. Secret purge skipped to avoid overwriting your newer clipboard data.'
    );
    return { ok: false, value: '', reason: 'permission' };
  }
}

function shouldBlockTrackedSensitivePaste(pasted: string) {
  if (!readSecurityPreferences().clipboardClear) return false;
  if (!trackedSensitiveClipboardText) return false;
  if (Date.now() < trackedSensitiveClipboardExpiresAt) return false;
  return pasted === trackedSensitiveClipboardText;
}

function installClipboardPasteGuard() {
  if (clipboardPasteGuardInstalled || typeof document === 'undefined') return;
  clipboardPasteGuardInstalled = true;

  document.addEventListener('paste', (event) => {
    const pasted = event.clipboardData?.getData('text') || '';
    if (!pasted) return;
    if (!shouldBlockTrackedSensitivePaste(pasted)) return;
    event.preventDefault();
  }, true);
}

async function purgeClipboardNow(): Promise<boolean> {
  if (!readSecurityPreferences().clipboardClear) return true;
  if (!trackedSensitiveClipboardText) return true;

  const readResult = await readClipboardTextForSafePurge();
  if (!readResult.ok) {
    if (readResult.reason === 'unsupported') {
      clearTrackedSensitiveClipboardText();
      return true;
    }
    return false;
  }
  if (readResult.value !== trackedSensitiveClipboardText) {
    clearTrackedSensitiveClipboardText();
    return true;
  }

  const purgePlaceholder = buildPurgePlaceholderText();
  if (navigator.clipboard?.writeText) {
    try {
      // Avoid empty-string writes because some browsers/OS ignore them and keep old value.
      // Use a unique placeholder so clipboard managers treat this as a fresh overwrite.
      await navigator.clipboard.writeText(purgePlaceholder);
      clearTrackedSensitiveClipboardText();
      return true;
    } catch {
      emitClipboardWarning(
        'clipboard_purge_failed',
        'Clipboard clear failed because write permission was blocked. Keep the copied secret usage minimal.'
      );
      // Continue to fallback copy if background clipboard write is blocked.
    }
  }
  const purged = fallbackCopy(purgePlaceholder);
  if (purged) {
    clearTrackedSensitiveClipboardText();
  } else {
    emitClipboardWarning(
      'clipboard_purge_failed',
      'Clipboard clear failed. Please manually copy a non-sensitive value to replace the previous secret.'
    );
  }
  return purged;
}

async function tryPurgeClipboard(sequence: number): Promise<boolean> {
  if (sequence !== purgeSequence) return true;
  const purged = await purgeClipboardNow();
  if (purged && deferredPurgeSequence === sequence) {
    if (removeDeferredPurgeListeners) {
      removeDeferredPurgeListeners();
      removeDeferredPurgeListeners = null;
    }
    deferredPurgeSequence = null;
  }
  return purged;
}

function scheduleDeferredPurge(sequence: number) {
  if (deferredPurgeSequence === sequence && removeDeferredPurgeListeners) return;
  if (removeDeferredPurgeListeners) {
    removeDeferredPurgeListeners();
  }

  deferredPurgeSequence = sequence;

  const attempt = () => {
    if (deferredPurgeSequence !== sequence) return;
    void tryPurgeClipboard(sequence);
  };

  const onVisibilityChange = () => {
    if (document.visibilityState === 'visible') {
      attempt();
    }
  };

  window.addEventListener('pointerdown', attempt, true);
  window.addEventListener('keydown', attempt, true);
  window.addEventListener('focus', attempt);
  document.addEventListener('visibilitychange', onVisibilityChange);

  removeDeferredPurgeListeners = () => {
    window.removeEventListener('pointerdown', attempt, true);
    window.removeEventListener('keydown', attempt, true);
    window.removeEventListener('focus', attempt);
    document.removeEventListener('visibilitychange', onVisibilityChange);
  };
}

function scheduleClipboardPurge() {
  purgeSequence += 1;
  cancelScheduledClipboardPurge();
  if (!readSecurityPreferences().clipboardClear) return;

  const delayMs = readClipboardPurgeDelayMs();
  const currentSequence = purgeSequence;
  purgeTimerId = window.setTimeout(async () => {
    const purged = await tryPurgeClipboard(currentSequence);
    if (!purged) {
      scheduleDeferredPurge(currentSequence);
    }
  }, delayMs);
}

export async function copyTextToClipboardSecure(
  value: string,
  options: { sensitive?: boolean; requireUserAction?: boolean } = {},
): Promise<boolean> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  const text = String(value ?? '');
  if (!text.trim()) return false;
  const requireUserAction = options.requireUserAction !== false;

  if (requireUserAction && !hasActiveUserGesture()) {
    emitClipboardWarning(
      'user_activation_required',
      'Copy blocked for security: trigger copy directly from a click/tap action.'
    );
    return false;
  }

  let copied = false;
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch {
      emitClipboardWarning(
        'clipboard_permission_failed',
        'Clipboard permission blocked. Falling back to legacy copy behavior.'
      );
      copied = fallbackCopy(text);
    }
  } else {
    emitClipboardWarning(
      'clipboard_permission_failed',
      'Clipboard API unavailable. Falling back to legacy copy behavior.'
    );
    copied = fallbackCopy(text);
  }

  if (!copied) {
    emitClipboardWarning(
      'clipboard_copy_failed',
      'Unable to copy to clipboard. Check browser clipboard permissions and retry.'
    );
    return false;
  }

  const shouldPurge = options.sensitive !== false;
  if (shouldPurge) {
    const delayMs = readClipboardPurgeDelayMs();
    installClipboardPasteGuard();
    trackSensitiveClipboardText(text, delayMs);
    scheduleClipboardPurge();
  }

  return true;
}

export function clearClipboardPurgeTimer() {
  cancelScheduledClipboardPurge();
}

export async function purgeTrackedClipboardImmediately() {
  const shouldPurge = Boolean(trackedSensitiveClipboardText) || purgeTimerId !== null || deferredPurgeSequence !== null;
  cancelScheduledClipboardPurge();
  if (!shouldPurge) return;
  await purgeClipboardNow();
}
