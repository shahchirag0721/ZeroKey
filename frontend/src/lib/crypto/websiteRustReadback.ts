import artifactUrl from './vendor/personal-vault-readback.wasm?url&no-inline';
import { connectRustReadbackWorker } from './rustReadbackWorkerClient.ts';

const READBACK_BYTES = 8123;
const READBACK_SHA256 = '749652d5faa0f640927f53a93a4c4a9adb1343ac613f95ab34cb4513c8e134f1';

async function fetchPinnedArtifact(signal: AbortSignal) {
  const url = new URL(artifactUrl, window.location.href);
  if (url.origin !== window.location.origin) throw new Error('Invalid vault verifier origin.');
  const response = await fetch(url, { redirect: 'error', signal, credentials: 'same-origin' });
  if (!response.ok || response.headers.get('Content-Type')?.split(';', 1)[0] !== 'application/wasm' || !response.body) {
    throw new Error('Unable to load the vault verifier.');
  }
  const reader = response.body.getReader();
  const bytes = new Uint8Array(READBACK_BYTES);
  let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value.length > bytes.length - length) throw new Error('Invalid vault verifier length.');
      bytes.set(value, length);
      length += value.length;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  if (length !== bytes.length) throw new Error('Invalid vault verifier length.');
  return bytes;
}

export async function openPinnedPersonalVaultReadback(signal: AbortSignal) {
  signal.throwIfAborted();
  const artifact = await fetchPinnedArtifact(signal);
  signal.throwIfAborted();
  const worker = new Worker(new URL('../../workers/vaultReadbackWorker.ts', import.meta.url), { type: 'module' });
  return connectRustReadbackWorker(worker, artifact, READBACK_SHA256, signal);
}
