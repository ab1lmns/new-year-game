import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { createClient } from '@supabase/supabase-js';

const {
  VITE_SUPABASE_URL: url,
  VITE_SUPABASE_PUBLISHABLE_KEY: key,
  DINNER_TEST_ADMIN_EMAIL: email,
  DINNER_TEST_ADMIN_PASSWORD: password,
} = process.env;

if (![url, key, email, password].every(Boolean)) {
  console.error('Укажите URL, publishable key и данные администратора тестового проекта в .env.test.local.');
  process.exit(1);
}

function client() {
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

async function rpc(supabase, name, params, expected = 200) {
  const { data, error, status } = await supabase.rpc(name, params).abortSignal(AbortSignal.timeout(15000));
  assert.equal(status, expected, name + ': ' + (error?.message ?? status));
  return expected >= 400 ? error : data;
}

const admin = client();
const adminAuth = await admin.auth.signInWithPassword({ email, password });
assert.ifError(adminAuth.error);
const { code } = await rpc(admin, 'dinner_create');
const room = { p_code: code };
const lobby = await rpc(admin, 'dinner_read', { ...room, p_view: 'host' });

const attempts = await Promise.all(Array.from({ length: 201 }, async (_, index) => {
  const guest = client();
  const { error } = await guest.auth.signInAnonymously();
  if (error) return { authError: error.status ?? 0 };
  const response = await guest.rpc('dinner_join', { ...room, p_name: 'Тест ' + (index + 1) })
    .abortSignal(AbortSignal.timeout(15000));
  return { guest, status: response.status, message: response.error?.message };
}));

const authFailures = attempts.filter(attempt => attempt.authError !== undefined);
assert.equal(authFailures.length, 0, 'Ошибки Auth: ' + authFailures.map(attempt => attempt.authError).join(', '));
const entrants = attempts.filter(attempt => attempt.status === 200);
assert.equal(entrants.length, 200);
const rejected = attempts.filter(attempt => attempt.status !== 200);
assert.equal(rejected.length, 1);
assert.equal(rejected[0].status, 409);
assert.equal(rejected[0].message, 'Все 200 мест заняты');

const round = { ...room, p_round_id: lobby.roundId };
const started = await rpc(admin, 'dinner_round', { ...round, p_action: 'start', p_target: 150 });
await delay(started.startAt - started.serverNow + 80);

await Promise.all(entrants.map(async ({ guest }, index) => {
  const score = taps => rpc(guest, 'dinner_score', { ...round, p_taps: taps });
  await delay(index % 15 * 18);
  for (const taps of [30, 60, 90, 120]) {
    assert.equal((await score(taps)).player.taps, taps);
    if (taps === 60) {
      const state = await rpc(guest, 'dinner_read', { ...room, p_view: 'guest' });
      assert.equal(state.player.taps, taps);
    }
    await delay(300);
  }
}));
const finishes = await Promise.all(entrants.map(async ({ guest }) => ({
  guest, ...await guest.rpc('dinner_score', { ...round, p_taps: 150 }).abortSignal(AbortSignal.timeout(15000)),
})));
const winners = finishes.filter(result => result.status === 200);
assert.equal(winners.length, 1);
assert.equal(winners[0].data.player.place, 1);
assert.equal(finishes.filter(result => result.status === 409).length, 199);
const repeat = await rpc(winners[0].guest, 'dinner_score', { ...round, p_taps: 150 });
assert.equal(repeat.player.place, 1);
const results = await rpc(admin, 'dinner_read', { ...room, p_view: 'screen' });
assert.equal(results.phase, 'finished');
assert.equal(results.results.length, 200);
assert.equal(results.leaders.length, 10);
assert.ok(results.results.slice(1).every(player => player.taps === 120 && player.place === null));
await rpc(admin, 'dinner_round', { ...round, p_action: 'reset' });
await rpc(entrants[0].guest, 'dinner_score', { ...round, p_taps: 150 }, 409);
console.log('Supabase: 200 игроков, один гость сверх лимита отклонён, один победитель, счёт остальных заморожен.');
