const QUICK_UNLOCK_WEB_FLAG = String(import.meta.env.VITE_ENABLE_WEB_QUICK_UNLOCK || '')
  .trim()
  .toLowerCase();

const WEB_QUICK_UNLOCK_ALLOWED = QUICK_UNLOCK_WEB_FLAG === 'true';

export function isWebQuickUnlockAllowed(): boolean {
  return WEB_QUICK_UNLOCK_ALLOWED;
}

export function getWebQuickUnlockPolicyMessage(): string {
  if (WEB_QUICK_UNLOCK_ALLOWED) {
    return 'Web quick unlock is enabled in reduced-trust mode. Use only on trusted devices.';
  }
  return 'Web quick unlock is disabled by default for security hardening.';
}
