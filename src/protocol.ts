export const DEFAULT_TARGET = 150;
export const MAX_PLAYERS = 200;
export const MAX_TARGET = 1000;
export const COUNTDOWN_MS = 3000;

export type Phase = 'lobby' | 'countdown' | 'playing' | 'finished';
export type Player = { id: string; name: string; taps: number; place: number | null };
export type Snapshot = {
  code: string;
  roundId: string;
  phase: Phase;
  startAt: number | null;
  serverNow: number;
  target: number;
  count: number;
  finished: number;
};
export type HostSnapshot = Snapshot & { players: Player[] };
export type GuestSnapshot = Snapshot & { player: Player };
export type ScreenSnapshot = Snapshot & { leaders: Player[]; results?: Player[] };
export type Session = { code: string; token: string };
