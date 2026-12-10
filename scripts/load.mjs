import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { performance } from 'node:perf_hooks';

const base = new URL('/api/rooms', process.argv[2] || 'http://localhost:5173').href;
let requests = 0;

async function call(path, token, body, expected = 200) {
  requests++;
  const response = await fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      ...(token && { Authorization: 'Bearer ' + token }),
      ...(body && { 'Content-Type': 'application/json' }),
    },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  const result = await response.json();
  assert.equal(response.status, expected, JSON.stringify(result));
  return result;
}

const started = performance.now();
const host = await call('', undefined, {}, 201);
const path = '/' + host.code;
const arrivals = await Promise.all(Array.from({ length: 201 }, async (_, i) => {
  requests++;
  const response = await fetch(base + path + '/join', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Тест ' + (i + 1) }),
    signal: AbortSignal.timeout(10000),
  });
  return { status: response.status, payload: await response.json() };
}));
assert.equal(arrivals.filter(x => x.status === 201).length, 200);
assert.deepEqual(arrivals.filter(x => x.status !== 201), [{ status: 409, payload: { error: 'Все 200 мест заняты' } }]);
const players = arrivals.filter(x => x.status === 201).map(x => x.payload);
const round = await call(path + '/start', host.token, { target: 150 });
await delay(round.startAt - round.serverNow + 50);

await Promise.all(players.map(async (guest, index) => {
  const score = taps => call(path + '/score', guest.token, { roundId: round.roundId, taps });
  await delay(index % 15 * 18);
  for (const taps of [30, 60, 90, 120]) {
    assert.equal((await score(taps)).player.taps, taps);
    if (taps === 60) assert.equal((await call(path + '/guest', guest.token)).player.taps, taps);
    await delay(300);
  }
}));
const finishes = await Promise.all(players.map(async guest => {
  requests++;
  const response = await fetch(base + path + '/score', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + guest.token },
    body: JSON.stringify({ roundId: round.roundId, taps: 150 }),
    signal: AbortSignal.timeout(10000),
  });
  return { guest, status: response.status, data: await response.json() };
}));
const accepted = finishes.filter(entry => entry.status === 200);
assert.equal(accepted.length, 1);
assert.equal(accepted[0].data.player.place, 1);
assert.equal(finishes.filter(entry => entry.status === 409).length, 199);
const repeat = await call(path + '/score', accepted[0].guest.token, { roundId: round.roundId, taps: 150 });
assert.equal(repeat.player.place, 1);
const screen = await call(path + '/screen');
assert.equal(screen.phase, 'finished');
assert.equal(screen.results.length, 200);
assert.equal(screen.leaders.length, 10);
assert.ok(screen.results.slice(1).every(player => player.taps === 120 && player.place === null));
await call(path + '/reset', host.token, {});
await call(path + '/score', players[0].token, { roundId: round.roundId, taps: 150 }, 409);
console.log('200 игроков, 201-я попытка отклонена, один победитель, счёт остальных заморожен.');
console.log(requests + ' HTTP-запросов за ' + ((performance.now() - started) / 1000).toFixed(1) + ' с.');
