import { deriveNobleArgon2id, type Argon2Profile, type Argon2WorkerMessage, type Argon2WorkerRequest } from './nobleArgon2.ts';
import { admitsHistoricalBrowserArgon2, BROWSER_QUEUE_LIMIT } from './argon2Policy.ts';

const STARTUP_TIMEOUT_MS = 12_000;

type Job = {
  request?: Argon2WorkerRequest;
  cancelled: boolean;
  resolve: (result: Uint8Array) => void;
  reject: (error: Error) => void;
  detach: () => void;
};

type RunningRequest = {
  id: number;
  length: number;
  resolve: (result: Uint8Array) => void;
  reject: (error: Error) => void;
};

type WorkerConnection = {
  worker: Worker;
  ready: Promise<Worker | null | Error>;
  running?: RunningRequest;
  close: (error?: Error) => void;
};

function cancelledDerivation() {
  return new DOMException('Cryptographic operation cancelled', 'AbortError');
}

export function createArgon2Executor(createWorker: () => Worker, canUseWorker: () => boolean) {
  const queue: Job[] = [];
  let active: Job | undefined;
  let connection: WorkerConnection | undefined;
  let initializationFailure: Error | undefined;
  let nextId = 0;

  function connect() {
    if (initializationFailure) return Promise.resolve(initializationFailure);
    if (!canUseWorker()) return Promise.resolve(null);
    if (connection) return connection.ready;
    let worker: Worker;
    try {
      worker = createWorker();
    } catch {
      return Promise.resolve(null);
    }
    let started: (result: Worker | null | Error) => void = () => undefined;
    const ready = new Promise<Worker | null | Error>(resolve => { started = resolve; });
    const entry: WorkerConnection = {
      worker, ready,
      close(error) {
        if (connection !== entry) return;
        connection = undefined;
        clearTimeout(timeout);
        worker.terminate();
        entry.running?.reject(error ?? new Error('Argon2 worker stopped'));
        entry.running = undefined;
        started(error ?? null);
      },
    };
    connection = entry;
    const timeout = setTimeout(() => entry.close(), STARTUP_TIMEOUT_MS);
    worker.onerror = () => entry.close();
    worker.onmessageerror = () => entry.close();
    worker.onmessage = ({ data }: MessageEvent<Argon2WorkerMessage>) => {
      if (connection !== entry) {
        if ('ok' in data && data.ok) new Uint8Array(data.bytes).fill(0);
        return;
      }
      if ('ready' in data) {
        clearTimeout(timeout);
        started(worker);
        return;
      }
      if ('fatal' in data) {
        initializationFailure = new Error('Browser crypto provider could not be verified');
        entry.close(initializationFailure);
        return;
      }
      const current = entry.running;
      if (!current || data.id !== current.id) {
        if (data.ok) new Uint8Array(data.bytes).fill(0);
        return;
      }
      entry.running = undefined;
      if (data.ok && data.bytes.byteLength === current.length) {
        current.resolve(new Uint8Array(data.bytes));
      } else {
        if (data.ok) new Uint8Array(data.bytes).fill(0);
        current.reject(new Error('Argon2 worker derivation failed'));
      }
    };
    return ready;
  }

  function post(entry: WorkerConnection, request: Argon2WorkerRequest): Promise<Uint8Array> {
    return new Promise((resolve, reject) => {
      entry.running = { id: request.id, length: request.lengthBytes, resolve, reject };
      try {
        entry.worker.postMessage(request, [request.salt.buffer]);
      } catch (error) {
        entry.running = undefined;
        reject(error);
      }
    });
  }

  async function compute(job: Job) {
    const request = job.request;
    job.request = undefined;
    if (!request) return;
    try {
      const worker = await connect();
      if (job.cancelled) return;
      if (worker instanceof Error) throw worker;
      const entry = connection;
      if (worker && entry?.worker !== worker) throw new Error('Argon2 worker stopped');
      const bytes = entry && worker
        ? await post(entry, request)
        : await deriveNobleArgon2id(request.secret, request.salt, request.profile, request.lengthBytes, request.personalization);
      if (job.cancelled) bytes.fill(0);
      else job.resolve(bytes);
    } finally {
      // The worker owns and clears a transferred salt. A fallback or failed
      // dispatch leaves the snapshot in this realm.
      if (request.salt.byteLength) request.salt.fill(0);
    }
  }

  function pump() {
    if (active) return;
    const job = queue.shift();
    if (!job) return;
    active = job;
    void compute(job).catch(error => job.reject(error)).finally(() => {
      job.detach();
      active = undefined;
      pump();
    });
  }

  function cancel(job: Job) {
    job.cancelled = true;
    job.request?.salt.fill(0);
    job.request = undefined;
    job.detach();
    const index = queue.indexOf(job);
    if (index !== -1) queue.splice(index, 1);
    const error = cancelledDerivation();
    if (active === job) connection?.close(error);
    job.reject(error);
  }

  async function derive(
    secret: string, salt: Uint8Array, profile: Argon2Profile, lengthBytes: number,
    personalization?: string, signal?: AbortSignal,
  ): Promise<Uint8Array> {
    if (signal?.aborted) throw cancelledDerivation();
    const acceptedProfile = profile && {
      memoryKib: profile.memoryKib, iterations: profile.iterations, parallelism: profile.parallelism,
    };
    if (!admitsHistoricalBrowserArgon2(acceptedProfile)) throw new Error('Unsupported browser Argon2 profile');
    if (queue.length + Number(Boolean(active)) >= BROWSER_QUEUE_LIMIT) {
      throw new Error('Too many local cryptographic operations');
    }
    return new Promise((resolve, reject) => {
      const job: Job = {
        request: { id: ++nextId, secret, salt: Uint8Array.from(salt), profile: acceptedProfile, lengthBytes, personalization },
        cancelled: false, resolve, reject,
        detach: () => signal?.removeEventListener('abort', abort),
      };
      const abort = () => cancel(job);
      signal?.addEventListener('abort', abort, { once: true });
      queue.push(job);
      pump();
    });
  }

  return Object.assign(derive, {
    cancelAll() {
      for (const job of queue.splice(0)) cancel(job);
      if (active) cancel(active);
      connection?.close();
    },
  });
}
