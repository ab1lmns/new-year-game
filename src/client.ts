import { useCallback, useEffect, useRef, useState } from 'react';
import type { Session, Snapshot } from './protocol';

import { ApiError } from './request-error';
import { cloudRequest, isCloud, watchCloudRoom } from './supabase';

export { ApiError };

export async function api<T>(route: string, token?: string, body?: object, signal?: AbortSignal): Promise<T> {
  const requestSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(5000)]) : AbortSignal.timeout(5000);
  if (isCloud) return cloudRequest<T>(route, body, requestSignal);
  const response = await fetch('/api/rooms' + route, {
    method: body ? 'POST' : 'GET',
    headers: {
      ...(token && { Authorization: 'Bearer ' + token }),
      ...(body && { 'Content-Type': 'application/json' }),
    },
    body: body && JSON.stringify(body),
    signal: requestSignal,
  });
  const result = await response.json();
  if (!response.ok) throw new ApiError(response.status, result.error);
  return result;
}

export function errorText(error: unknown) {
  return error instanceof ApiError ? error.message : 'Связь потеряна. Попробуйте ещё раз';
}

export function getSession(key: string): Session | null {
  try {
    const session = JSON.parse(localStorage.getItem(key) ?? 'null');
    return session && typeof session.code === 'string' && typeof session.token === 'string' ? session : null;
  } catch {
    return null;
  }
}

export function storeSession(key: string, session: Session | null) {
  if (session) localStorage.setItem(key, JSON.stringify(session));
  else localStorage.removeItem(key);
}

export function useRoom<T extends Snapshot>(route: string | null, token: string | undefined, delay: number) {
  const [state, setState] = useState<{ snapshot: T; receivedAt: number }>();
  const [error, setError] = useState<unknown>();
  const revision = useRef(0);
  const phase = useRef<Snapshot['phase']>(undefined);
  const requestRefresh = useRef<() => void>(undefined);

  const refresh = useCallback(() => requestRefresh.current?.(), []);

  const accept = useCallback((snapshot: T) => {
    revision.current++;
    phase.current = snapshot.phase;
    setState({ snapshot, receivedAt: performance.now() });
    setError(undefined);
  }, []);

  useEffect(() => {
    setState(undefined);
    setError(undefined);
    phase.current = undefined;
    if (!route) return;

    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let running = false;
    let stopped = false;
    let lastRequest = -Infinity;
    let queued = false;
    const schedule = (after: number) => {
      clearTimeout(timer);
      if (!stopped && !running && !controller.signal.aborted) timer = setTimeout(poll, after);
    };
    const requestNow = () => {
      if (running) queued = true;
      else schedule(0);
    };
    requestRefresh.current = requestNow;
    async function poll() {
      running = true;
      lastRequest = performance.now();
      const started = revision.current;
      try {
        const snapshot = await api<T>(route!, token, undefined, controller.signal);
        if (!controller.signal.aborted && started === revision.current) accept(snapshot);
      } catch (error) {
        if (!controller.signal.aborted && started === revision.current) setError(error);
        if (error instanceof ApiError && [401, 403, 404, 410].includes(error.status)) stopped = true;
      } finally {
        running = false;
      }
      const next = queued ? 0 : delay;
      queued = false;
      schedule(next);
    }
    void poll();
    watchCloudRoom(route, () => {
      if (phase.current === 'countdown' || phase.current === 'playing') requestNow();
      else schedule(Math.max(0, 500 - (performance.now() - lastRequest)));
    }, controller.signal);
    return () => {
      controller.abort();
      clearTimeout(timer);
      requestRefresh.current = undefined;
    };
  }, [route, token, delay, accept]);

  return { state, error, accept, refresh };
}

export function usePhase(state: { snapshot: Snapshot; receivedAt: number } | undefined) {
  const [tick, setTick] = useState(() => performance.now());
  const snapshot = state?.snapshot;
  const startAt = snapshot?.startAt;

  useEffect(() => {
    if (!state || !snapshot || startAt == null || snapshot.phase === 'finished') return;
    const until = state.receivedAt + startAt - snapshot.serverNow + 850;
    if (performance.now() >= until) {
      setTick(performance.now());
      return;
    }
    const id = window.setInterval(() => {
      const elapsed = performance.now();
      setTick(elapsed);
      if (elapsed >= until) window.clearInterval(id);
    }, 80);
    return () => window.clearInterval(id);
  }, [startAt, snapshot?.phase, state?.receivedAt, snapshot?.serverNow]);

  const now = state ? state.snapshot.serverNow + Math.max(0, tick - state.receivedAt) : 0;
  const seconds = startAt == null ? 0 : Math.max(0, Math.ceil((startAt - now) / 1000));
  const phase = snapshot?.phase === 'countdown' && !seconds ? 'playing' : snapshot?.phase;
  return { phase, seconds, cheer: phase === 'playing' && startAt != null && now - startAt < 850 };
}
