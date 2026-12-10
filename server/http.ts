import { networkInterfaces } from 'node:os';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { BattleError, createBattle } from './battle.ts';

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 4096) throw new BattleError(413, 'Слишком большой запрос');
  }
  try {
    const data: unknown = JSON.parse(body);
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error();
    return data as Record<string, unknown>;
  } catch {
    throw new BattleError(400, 'Некорректный запрос');
  }
}

export function createMiddleware(battle = createBattle()) {
  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const path = (req.url ?? '').split('?')[0];
    if (!path.startsWith('/api/')) return next();

    function send(status: number, data: unknown) {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(data));
    }

    try {
      if (path === '/api/rooms/network' && req.method === 'GET') {
        const interfaces = networkInterfaces();
        const candidates = [...(interfaces.en0 ?? []), ...Object.values(interfaces).flatMap(entries => entries ?? [])];
        const wifi = candidates.find(entry => entry.family === 'IPv4' && !entry.internal &&
          /^(192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(entry.address));
        return send(200, { address: wifi?.address ?? null });
      }
      if (path === '/api/rooms' && req.method === 'POST') return send(201, battle.create());
      const match = /^\/api\/rooms\/([A-Z2-9]{5})\/(screen|host|guest|join|start|end|reset|score|kick)$/.exec(path);
      if (!match) throw new BattleError(404, 'Страница не найдена');

      const [, code, action] = match;
      const token = req.headers.authorization?.match(/^Bearer ([\w-]+)$/)?.[1] ?? '';
      if (req.method === 'GET') {
        if (action === 'screen') return send(200, battle.screen(code));
        if (action === 'host') return send(200, battle.host(code, token));
        if (action === 'guest') return send(200, battle.guest(code, token));
      }
      if (req.method === 'POST') {
        if (action === 'join') return send(201, battle.join(code, (await readBody(req)).name, token));
        if (action === 'start') return send(200, battle.start(code, token, (await readBody(req)).target));
        if (action === 'end') return send(200, battle.end(code, token));
        if (action === 'reset') return send(200, battle.reset(code, token));
        if (action === 'kick') {
          const { playerId, roundId } = await readBody(req);
          return send(200, battle.kick(code, token, roundId, playerId));
        }
        if (action === 'score') {
          const { roundId, taps } = await readBody(req);
          return send(200, battle.score(code, token, roundId, taps));
        }
      }
      throw new BattleError(405, 'Метод недоступен');
    } catch (error) {
      if (error instanceof BattleError) return send(error.status, { error: error.message });
      console.error(error);
      return send(500, { error: 'Ошибка сервера' });
    }
  };
}
