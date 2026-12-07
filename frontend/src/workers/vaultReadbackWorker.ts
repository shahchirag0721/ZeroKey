/// <reference lib="webworker" />
import {
  loadRustReadbackModule, READBACK_FRAME_BYTES, type ReadbackPhase,
} from '../lib/crypto/rustRecoveryReadback.ts';

/** The same handler can be exercised in an isolated Node worker thread. */
export function createRustReadbackWorkerHandler() {
  let initialized = false;
  let submit: Awaited<ReturnType<typeof loadRustReadbackModule>> | undefined;
  return async ({ request, reply }: {
    request?: { kind?: string; artifact?: unknown; sha256?: unknown; frame?: unknown; phase?: ReadbackPhase };
    reply?: MessagePort;
  }) => {
    if (!(reply instanceof MessagePort)) return;
    let success = false;
    try {
      if (request?.kind === 'init' && !initialized) {
        initialized = true;
        if (request.artifact instanceof Uint8Array && request.artifact.buffer instanceof ArrayBuffer
          && typeof request.sha256 === 'string') {
          submit = await loadRustReadbackModule(new Uint8Array(request.artifact.buffer, request.artifact.byteOffset, request.artifact.byteLength),
            request.sha256);
          success = true;
        }
      } else if (request?.kind === 'check' && request.frame instanceof Uint8Array
        && request.frame.buffer instanceof ArrayBuffer && request.frame.buffer.byteLength <= READBACK_FRAME_BYTES) {
        const frame = request.frame;
        const phase = request.phase;
        try {
          if (submit && (phase === 0 || phase === 1 || phase === 2)) {
            success = await submit(arena => {
              arena.set(frame);
              return frame.byteLength;
            }, phase);
          }
        } finally {
          frame.fill(0);
        }
      }
    } catch {
      // The transport has no diagnostic channel for credentials or frames.
      success = false;
    } finally {
      reply.postMessage(success);
      reply.close();
    }
  };
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  const handle = createRustReadbackWorkerHandler();
  (self as unknown as DedicatedWorkerGlobalScope).onmessage = event => { void handle(event.data); };
}
