import { useCallback, useEffect, useState } from 'react';
import { cooldownKey, localVaultDeadline } from '@/lib/localVaultThrottle';
import { authCooldownChanged, captureAuthCooldown, readAuthDeadline } from '@/lib/authCooldownStore';

export function useAuthCooldown(flow: string, account = '') {
  const key = cooldownKey(flow, account);
  const getDeadline = useCallback(() => flow === 'local-vault' ? localVaultDeadline(account) : readAuthDeadline(key), [account, flow, key]);
  const remainingSeconds = useCallback(() => Math.max(0, Math.ceil((getDeadline() - Date.now()) / 1000)), [getDeadline]);
  const [, tick] = useState(0);
  useEffect(() => {
    let timer: number | undefined;
    function update() {
      window.clearTimeout(timer);
      tick(value => value + 1);
      if (remainingSeconds() > 0) timer = window.setTimeout(update, 1000 - Date.now() % 1000);
    }
    update();
    window.addEventListener('storage', update);
    window.addEventListener(authCooldownChanged, update);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('storage', update);
      window.removeEventListener(authCooldownChanged, update);
      document.removeEventListener('visibilitychange', update);
    };
  }, [remainingSeconds]);
  return { seconds: remainingSeconds(), isBlocked: () => remainingSeconds() > 0,
    capture: (error: unknown) => captureAuthCooldown(flow, account, error) };
}
