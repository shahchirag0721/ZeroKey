import {
  bindRustVaultReadback, MAX_READBACK_ARTIFACT_BYTES, READBACK_FRAME_BYTES, type ReadbackPhase,
} from './rustRecoveryReadback.ts';

type Request = { kind: 'init'; artifact: Uint8Array<ArrayBuffer>; sha256: string }
  | { kind: 'check'; frame: Uint8Array<ArrayBuffer>; phase: ReadbackPhase };
type ReadbackWorker = Pick<Worker, 'postMessage' | 'terminate'>
  & Partial<Pick<Worker, 'addEventListener' | 'removeEventListener'>>;

/** Private readback worker. One bounded exchange is in flight at a time.
 * Each response uses its own transferred port. No provider keys cross it. */
export async function connectRustReadbackWorker(
  worker: ReadbackWorker,
  artifact: Uint8Array<ArrayBuffer>,
  sha256: string,
  signal?: AbortSignal,
) {
  let closed = false;
  let cancelPending: (() => void) | undefined;
  function close() {
    if (closed) return;
    closed = true;
    worker.removeEventListener?.('error', close);
    worker.removeEventListener?.('messageerror', close);
    signal?.removeEventListener('abort', close);
    cancelPending?.();
    worker.terminate();
  }
  worker.addEventListener?.('error', close);
  worker.addEventListener?.('messageerror', close);
  signal?.addEventListener('abort', close, { once: true });
  function exchange(request: Request, transfer: ArrayBuffer): Promise<boolean> {
    if (closed || cancelPending) return Promise.reject(new Error('Vault SDK worker unavailable or busy'));
    return new Promise((resolve, reject) => {
      const { port1, port2 } = new MessageChannel();
      const deadline = setTimeout(close, 12_000);
      const release = () => {
        clearTimeout(deadline);
        port1.onmessage = null;
        port1.onmessageerror = null;
        port1.close();
        cancelPending = undefined;
      };
      cancelPending = () => {
        release();
        reject(new Error('Vault SDK worker stopped'));
      };
      port1.onmessageerror = close;
      port1.onmessage = ({ data }) => {
        if (typeof data !== 'boolean') {
          close();
          return;
        }
        release();
        resolve(data);
      };
      try {
        worker.postMessage({ request, reply: port2 }, [transfer, port2]);
      } catch {
        port2.close();
        close();
      }
    });
  }
  try {
    signal?.throwIfAborted();
    if (artifact.byteLength > MAX_READBACK_ARTIFACT_BYTES || !/^[0-9a-f]{64}$/.test(sha256)) {
      throw new Error('Unexpected vault SDK worker artifact metadata');
    }
    const bytes = artifact.slice();
    if (!await exchange({ kind: 'init', artifact: bytes, sha256 }, bytes.buffer)) {
      throw new Error('Vault SDK worker integrity or startup failed');
    }
    const binding = bindRustVaultReadback(async (encode, phase) => {
      const buffer = new Uint8Array(READBACK_FRAME_BYTES);
      try {
        const frame = buffer.subarray(0, encode(buffer));
        return await exchange({ kind: 'check', frame, phase }, buffer.buffer);
      } finally {
        if (buffer.byteLength) buffer.fill(0);
      }
    }, () => {
      if (closed) throw new Error('Vault SDK worker stopped');
    });
    return Object.freeze({ ...binding, close });
  } catch (error) {
    close();
    throw error;
  }
}
