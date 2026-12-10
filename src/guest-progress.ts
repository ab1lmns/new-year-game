import { useEffect, useRef, useState } from 'react';
import { ApiError, api } from './client';
import type { GuestSnapshot, Session, Phase } from './protocol';

export function useGuestProgress(
  session: Session, snapshot: GuestSnapshot, phase: Phase, connected: boolean,
  onFinish: (snapshot: GuestSnapshot) => void, refresh: () => void,
) {
  // The component is keyed by round ID so pending work can't carry into a new round.
  const progress = useRef({ local: snapshot.player.taps, confirmed: snapshot.player.taps, place: snapshot.player.place });
  const [view, setView] = useState(progress.current);
  const [offline, setOffline] = useState(false);
  const busy = useRef(false);
  const request = useRef<AbortController | null>(null);
  const publish = () => setView({ ...progress.current });

  useEffect(() => {
    const player = snapshot.player;
    const current = progress.current;
    current.confirmed = Math.max(current.confirmed, player.taps);
    current.local = snapshot.phase === 'finished' ? player.taps : Math.max(current.local, player.taps);
    current.place = player.place ?? current.place;
    publish();
    if (current.confirmed >= current.local) setOffline(false);
  }, [snapshot.player.taps, snapshot.player.place, snapshot.phase]);

  async function flush() {
    const current = progress.current;
    if (phase !== 'playing' || !connected || busy.current || current.local <= current.confirmed) return;
    busy.current = true;
    const controller = new AbortController();
    request.current = controller;
    const sent = current.local;
    let accepted = false;
    try {
      const update = await api<GuestSnapshot>('/' + session.code + '/score', session.token, {
        roundId: snapshot.roundId,
        taps: sent,
      }, controller.signal);
      if (controller.signal.aborted) return;
      current.confirmed = Math.max(current.confirmed, update.player.taps);
      current.place = update.player.place ?? current.place;
      publish();
      setOffline(false);
      if (update.phase === 'finished') onFinish(update);
      else accepted = true;
    } catch (error) {
      if (!controller.signal.aborted) {
        if (error instanceof ApiError && [409, 410].includes(error.status)) refresh();
        else setOffline(true);
      }
    } finally {
      if (request.current === controller) {
        busy.current = false;
        request.current = null;
      }
    }
    if (accepted && current.local === snapshot.target && sent < snapshot.target) void flush();
  }

  useEffect(() => {
    if (phase !== 'playing' || !connected) return;
    const timer = window.setInterval(() => void flush(), 300);
    return () => window.clearInterval(timer);
  }, [phase, connected, session, snapshot.roundId, snapshot.target]);

  useEffect(() => () => {
    request.current?.abort();
    request.current = null;
    busy.current = false;
  }, []);

  function tap() {
    const current = progress.current;
    if (phase !== 'playing' || current.local >= snapshot.target) return false;
    current.local++;
    publish();
    if (current.local === snapshot.target) void flush();
    return true;
  }

  return { ...view, offline, tap };
}
