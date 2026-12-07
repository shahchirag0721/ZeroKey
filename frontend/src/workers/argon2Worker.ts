/// <reference lib="webworker" />
import { deriveNobleArgon2id, type Argon2WorkerMessage, type Argon2WorkerRequest } from '../lib/crypto/nobleArgon2.ts';

async function start() {
  const provider = import.meta.env.MODE !== 'crypto-noble-baseline'
    ? await import('../lib/crypto/openPgpArgon2id.ts').then(module => module.openBrowserWasmArgon2id())
    : null;
  self.onmessage = async (event: MessageEvent<Argon2WorkerRequest>) => {
    const { id, secret, salt, profile, lengthBytes, personalization } = event.data;
    let bytes: Uint8Array | undefined;
    try {
      const optimized = provider?.derive(event.data);
      bytes = optimized ?? await deriveNobleArgon2id(secret, salt, profile, lengthBytes, personalization);

      const buffer = bytes.buffer;
      if (!(buffer instanceof ArrayBuffer)) throw new Error('Argon2 worker result is not transferable');
      const response: Argon2WorkerMessage = { id, ok: true, bytes: buffer, provider: optimized ? 'openpgp' : 'noble' };
      self.postMessage(response, [buffer]);
      bytes = undefined;
    } catch {
      const response: Argon2WorkerMessage = { id, ok: false };
      self.postMessage(response);
    } finally {
      salt.fill(0);
      if (bytes?.byteLength) bytes.fill(0);
    }
  };
  const ready: Argon2WorkerMessage = { ready: true };
  self.postMessage(ready);
}

void start().catch(() => {
  const message: Argon2WorkerMessage = { fatal: true };
  self.postMessage(message);
});
