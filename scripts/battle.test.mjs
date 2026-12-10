import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle } from '../server/battle.ts';

test('гости, отсчёт, монотонный счёт, финиш и новый раунд', () => {
  let time = 1000;
  const battle = createBattle(() => time);
  const host = battle.create();
  const { code } = host;
  const first = battle.join(code, '  Алия ');
  const second = battle.join(code, 'Данияр');
  const third = battle.join(code, 'Малика');
  assert.equal(battle.screen(code).count, 3);
  assert.throws(() => battle.start(code, first.token, 300), { status: 403 });
  for (const invalid of [0, 1001, 1.5, '300']) {
    assert.throws(() => battle.start(code, host.token, invalid), { status: 400 });
  }
  const { roundId, startAt } = battle.start(code, host.token, 300);
  assert.equal(battle.screen(code).phase, 'countdown');
  assert.equal(battle.screen(code).target, 300);
  assert.throws(() => battle.join(code, 'Новый гость'), { status: 409 });
  assert.throws(() => battle.score(code, first.token, roundId, 1), { status: 409 });

  time = startAt;
  assert.throws(() => battle.score(code, first.token, roundId, 301), { status: 400 });
  assert.throws(() => battle.score(code, host.token, roundId, 1), { status: 401 });
  battle.score(code, first.token, roundId, 2);
  assert.equal(battle.score(code, first.token, roundId, 1).player.taps, 2);
  assert.equal(battle.guest(code, first.token).player.name, 'Алия');
  assert.equal(battle.guest(code, first.token).player.taps, 2);
  battle.score(code, third.token, roundId, 42);
  assert.equal(battle.score(code, second.token, roundId, 299).phase, 'playing');
  assert.equal(battle.score(code, second.token, roundId, 300).player.place, 1);
  assert.equal(battle.score(code, second.token, roundId, 300).player.place, 1);
  assert.throws(() => battle.score(code, third.token, roundId, 300), { status: 409 });
  assert.throws(() => battle.score(code, first.token, roundId, 5), { status: 409 });
  const results = battle.screen(code);
  assert.equal(results.phase, 'finished');
  assert.equal(results.finished, 1);
  assert.deepEqual(results.results.map(player => [player.name, player.taps, player.place]),
    [['Данияр', 300, 1], ['Малика', 42, null], ['Алия', 2, null]]);

  const reset = battle.reset(code, host.token);
  assert.equal(reset.count, 3);
  assert.equal(reset.phase, 'lobby');
  assert.equal(reset.target, 300);
  assert.notEqual(reset.roundId, roundId);
  assert.throws(() => battle.score(code, first.token, roundId, 3), { status: 409 });
  assert.equal(battle.guest(code, first.token).player.taps, 0);

  const next = battle.start(code, host.token, 90);
  assert.equal(next.target, 90);
  time = next.startAt;
  battle.score(code, second.token, next.roundId, 2);
  battle.end(code, host.token);
  assert.equal(battle.screen(code).results[0].taps, 2);
  assert.equal(battle.screen(code).results[0].place, null);
});

test('лимит комнаты и данные проектора', () => {
  let time = 1000;
  const battle = createBattle(() => time);
  const { code, token } = battle.create();
  const guests = Array.from({ length: 200 }, (_, i) => battle.join(code, 'Гость ' + i));
  assert.throws(() => battle.join(code, 'Гость 201'), { status: 409, message: 'Все 200 мест заняты' });
  const round = battle.start(code, token);
  assert.equal(round.target, 150);
  time = round.startAt;
  const score = battle.score(code, guests[199].token, round.roundId, 40);
  assert.equal(score.player.taps, 40);
  assert.equal(battle.screen(code).leaders.length, 10);
  assert.equal(battle.screen(code).leaders[0].name, 'Гость 199');
  assert.equal(battle.screen(code).results, undefined);
  assert.equal(battle.guest(code, guests[0].token).player.taps, 0);
});

test('ведущий удаляет гостя из текущего раунда, не меняя завершённые результаты', () => {
  let time = 1000;
  const battle = createBattle(() => time);
  const host = battle.create();
  const { code } = host;
  const a = battle.join(code, 'Алия');
  const b = battle.join(code, 'Данияр');
  const c = battle.join(code, 'Малика');
  const otherHost = battle.create();
  const otherGuest = battle.join(otherHost.code, 'Другой игрок');
  const aId = battle.guest(code, a.token).player.id;
  const bId = battle.guest(code, b.token).player.id;
  const cId = battle.guest(code, c.token).player.id;
  const otherId = battle.guest(otherHost.code, otherGuest.token).player.id;
  const { roundId } = battle.host(code, host.token);

  assert.throws(() => battle.kick(code, otherHost.token, roundId, aId), { status: 403 });
  assert.equal(battle.kick(code, host.token, roundId, otherId).count, 3);
  assert.equal(battle.kick(code, host.token, roundId, aId).count, 2);
  assert.equal(battle.kick(code, host.token, roundId, aId).count, 2);
  assert.throws(() => battle.guest(code, a.token), { status: 410 });
  assert.throws(() => battle.join(code, 'Алия', a.token), { status: 410 });

  time = battle.start(code, host.token, 300).startAt;
  battle.score(code, b.token, roundId, 280);
  assert.equal(battle.kick(code, host.token, roundId, bId).count, 1);
  assert.throws(() => battle.score(code, b.token, roundId, 300), { status: 410 });
  assert.equal(battle.score(code, c.token, roundId, 300).phase, 'finished');
  assert.throws(() => battle.kick(code, host.token, roundId, cId), { status: 409 });
  assert.deepEqual(battle.screen(code).results.map(player => player.name), ['Малика']);

  const reset = battle.reset(code, host.token);
  assert.equal(reset.count, 1);
  assert.throws(() => battle.kick(code, host.token, roundId, cId), { status: 409 });
  battle.join(code, 'Алия', a.token);
  battle.kick(code, host.token, reset.roundId, cId);
  const lastId = battle.host(code, host.token).players[0].id;
  battle.start(code, host.token, 300);
  assert.equal(battle.kick(code, host.token, reset.roundId, lastId).phase, 'finished');
  assert.equal(battle.screen(code).count, 0);
});
