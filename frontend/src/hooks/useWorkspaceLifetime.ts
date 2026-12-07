import { useCallback, useLayoutEffect, useRef } from 'react';
import { getAuthSessionGeneration } from '@/lib/authToken';

export function useWorkspaceLifetime(scope: string) {
  const current = useRef<{ controller: AbortController; scope: string; session: number } | null>(null);

  useLayoutEffect(() => {
    const controller = new AbortController();
    current.current = { controller, scope, session: getAuthSessionGeneration() };
    return () => {
      current.current = null;
      controller.abort();
    };
  }, [scope]);

  return useCallback(() => {
    const lifetime = current.current;
    return lifetime?.scope === scope && lifetime.session === getAuthSessionGeneration() ? lifetime.controller.signal : null;
  }, [scope]);
}
