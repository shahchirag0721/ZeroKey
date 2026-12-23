import { getAuthSessionGeneration } from '@/lib/authToken';

// Each preference endpoint has an independent queue. Merge only edited fields
// while the previous PUT is in flight. Never replay a hydrated snapshot.
export function createPreferenceSync<T extends object>() {
  function fresh() {
    return {
      generation: getAuthSessionGeneration(),
      revision: 0,
      pending: 0,
      changes: {} as Partial<T>,
      tail: Promise.resolve(),
    };
  }
  let active = fresh();

  function current() {
    if (active.generation !== getAuthSessionGeneration()) active = fresh();
    return active;
  }

  function captureRead() {
    const state = current();
    const revision = state.revision;
    const saving = state.pending > 0;
    return () => !saving && current() === state && state.pending === 0 && state.revision === revision;
  }

  async function save<R>(change: Partial<T>, write: (patch: Partial<T>) => Promise<R>): Promise<R | null> {
    const state = current();
    Object.assign(state.changes, change);
    state.pending++;
    const revision = ++state.revision;
    const latest = () => current() === state && state.revision === revision;
    const task = state.tail.then(async () => {
      if (!latest()) return null;
      const patch = state.changes;
      state.changes = {};
      const result = await write(patch);
      return latest() ? result : null;
    });
    state.tail = task.then(() => undefined, () => undefined);
    try {
      return await task;
    } finally {
      state.pending--;
    }
  }

  // A page refresh includes several independent requests. Order the groups
  // separately so its own preference GET cannot invalidate the outer guard.
  let latestRefresh = 0;
  function captureRefresh() {
    const readIsCurrent = captureRead();
    const id = ++latestRefresh;
    return () => id === latestRefresh && readIsCurrent();
  }

  return { captureRead, captureRefresh, save };
}
