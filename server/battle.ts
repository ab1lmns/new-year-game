import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import {
  COUNTDOWN_MS, DEFAULT_TARGET, MAX_PLAYERS, MAX_TARGET,
  type GuestSnapshot, type HostSnapshot, type Player, type ScreenSnapshot,
  type Session, type Snapshot,
} from '../src/protocol.ts';

type Room = {
  code: string;
  hostToken: string;
  roundId: string;
  target: number;
  startAt: number | null;
  ended: boolean;
  finished: number;
  guests: Map<string, Player>;
  removed: Set<string>;
};

export class BattleError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function createBattle(now = Date.now) {
  const rooms = new Map<string, Room>();
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

  function roomFor(code: string) {
    const room = rooms.get(code);
    if (!room) throw new BattleError(404, 'Комната не найдена');
    return room;
  }

  function hostFor(code: string, token: string) {
    const room = roomFor(code);
    if (room.hostToken !== token) throw new BattleError(403, 'Нужен доступ ведущего');
    return room;
  }

  function guestFor(room: Room, token: string) {
    const player = room.guests.get(token);
    if (!player) {
      if (room.removed.has(token)) throw new BattleError(410, 'Ведущий удалил вас из раунда');
      throw new BattleError(401, 'Войдите в комнату снова');
    }
    return player;
  }

  function snapshot(room: Room): Snapshot {
    const serverNow = now();
    let phase: Snapshot['phase'] = 'lobby';
    if (room.ended) phase = 'finished';
    else if (room.startAt !== null) phase = serverNow < room.startAt ? 'countdown' : 'playing';
    return {
      code: room.code, roundId: room.roundId, phase, startAt: room.startAt,
      serverNow, target: room.target, count: room.guests.size, finished: room.finished,
    };
  }

  function ordered(room: Room) {
    return Array.from(room.guests.values(), player => ({ ...player })).sort((a, b) =>
      (a.place ?? Infinity) === (b.place ?? Infinity)
        ? b.taps - a.taps || a.id.localeCompare(b.id)
        : (a.place ?? Infinity) - (b.place ?? Infinity));
  }

  function hostSnapshot(room: Room): HostSnapshot {
    return { ...snapshot(room), players: ordered(room) };
  }

  function guestSnapshot(room: Room, player: Player): GuestSnapshot {
    return { ...snapshot(room), player: { ...player } };
  }

  return {
    create(): Session {
      let code: string;
      do {
        code = Array.from({ length: 5 }, () => alphabet[randomInt(alphabet.length)]).join('');
      } while (rooms.has(code));
      const token = randomBytes(24).toString('base64url');
      rooms.set(code, {
        code, hostToken: token, roundId: randomUUID(), target: DEFAULT_TARGET,
        startAt: null, ended: false, finished: 0, guests: new Map(), removed: new Set(),
      });
      return { code, token };
    },

    join(code: string, input: unknown, token?: string): Session {
      const room = roomFor(code);
      if (token && room.removed.has(token)) {
        throw new BattleError(410, 'Ведущий удалил вас из раунда. Дождитесь нового раунда');
      }
      if (room.guests.size >= MAX_PLAYERS) throw new BattleError(409, 'Все 200 мест заняты');
      if (room.startAt !== null) throw new BattleError(409, 'Раунд уже начался. Дождитесь нового раунда');
      const name = typeof input === 'string' ? input.trim().replace(/\s+/g, ' ') : '';
      if (!name || name.length > 32) throw new BattleError(400, 'Введите имя длиной до 32 символов');
      const guestToken = randomBytes(24).toString('base64url');
      room.guests.set(guestToken, { id: randomUUID(), name, taps: 0, place: null });
      return { code, token: guestToken };
    },

    screen(code: string): ScreenSnapshot {
      const room = roomFor(code);
      if (room.ended) {
        const results = ordered(room);
        return { ...snapshot(room), leaders: results.slice(0, 10), results };
      }
      const leaders = room.startAt === null ? [] : ordered(room).slice(0, 10);
      return { ...snapshot(room), leaders };
    },

    host(code: string, token: string) {
      return hostSnapshot(hostFor(code, token));
    },

    guest(code: string, token: string) {
      const room = roomFor(code);
      return guestSnapshot(room, guestFor(room, token));
    },

    start(code: string, token: string, requestedTarget?: unknown) {
      const room = hostFor(code, token);
      if (room.startAt !== null || room.guests.size === 0) {
        throw new BattleError(409, 'Для старта нужен хотя бы один гость в лобби');
      }
      const target = requestedTarget === undefined ? room.target : requestedTarget;
      if (typeof target !== 'number' || !Number.isInteger(target) || target < 1 || target > MAX_TARGET) {
        throw new BattleError(400, 'Укажите целое число от 1 до ' + MAX_TARGET);
      }
      room.target = target;
      room.startAt = now() + COUNTDOWN_MS;
      return hostSnapshot(room);
    },

    kick(code: string, token: string, roundId: unknown, playerId: unknown) {
      const room = hostFor(code, token);
      if (room.roundId !== roundId) throw new BattleError(409, 'Раунд сменился');
      if (room.ended) throw new BattleError(409, 'Удалить игрока можно после начала нового раунда');
      for (const [guestToken, player] of room.guests) {
        if (player.id !== playerId) continue;
        room.guests.delete(guestToken);
        room.removed.add(guestToken);
        if (room.startAt !== null && room.guests.size === 0) room.ended = true;
        return hostSnapshot(room);
      }
      return hostSnapshot(room);
    },

    end(code: string, token: string) {
      const room = hostFor(code, token);
      if (room.startAt === null) throw new BattleError(409, 'Раунд ещё не начался');
      room.ended = true;
      return hostSnapshot(room);
    },

    reset(code: string, token: string) {
      const room = hostFor(code, token);
      if (!room.ended) throw new BattleError(409, 'Сначала завершите раунд');
      room.roundId = randomUUID();
      room.startAt = null;
      room.ended = false;
      room.finished = 0;
      room.removed.clear();
      for (const player of room.guests.values()) {
        player.taps = 0;
        player.place = null;
      }
      return hostSnapshot(room);
    },

    score(code: string, token: string, roundId: unknown, taps: unknown) {
      const room = roomFor(code);
      const player = guestFor(room, token);
      if (room.roundId !== roundId) throw new BattleError(409, 'Раунд сменился');
      if (player.place !== null) return guestSnapshot(room, player);
      if (snapshot(room).phase !== 'playing') throw new BattleError(409, 'Раунд сейчас не идёт');
      if (typeof taps !== 'number' || !Number.isInteger(taps) || taps < 0 || taps > room.target) {
        throw new BattleError(400, 'Недопустимый счёт');
      }

      player.taps = Math.max(player.taps, taps);
      if (player.taps === room.target) {
        player.place = ++room.finished;
        room.ended = true;
      }
      return guestSnapshot(room, player);
    },
  };
}
