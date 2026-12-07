import { createArgon2Executor } from './argon2WorkerClient.ts';

export const deriveBrowserArgon2id = createArgon2Executor(
  () => new Worker(new URL('../../workers/argon2Worker.ts', import.meta.url), { type: 'module' }),
  () => typeof Worker !== 'undefined' && (typeof location === 'undefined' || location.protocol !== 'file:'),
);

export function cancelBrowserArgon2Work() {
  deriveBrowserArgon2id.cancelAll();
}

if (typeof window !== 'undefined') window.addEventListener('pagehide', cancelBrowserArgon2Work);
