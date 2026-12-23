import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { createApp } from '../src/app.js';
import { randomInt } from 'node:crypto';
import { gradeSelection } from '../src/shared/bets.js';
import { games } from '../src/shared/games.js';

test('grades every market', () => {
  const g = (market, selection, h, a, line) => gradeSelection({ market, selection, line }, h, a);
  assert.equal(g('h2h', 'draw', 1, 1, 3), 'won');
  assert.equal(g('h2h', 'home', 1, 1, 3), 'lost');
  assert.equal(g('h2h', 'home', 1, 1, 2), 'void');
  assert.equal(g('spread', 'home', 1, 1, -0.5), 'lost');
  assert.equal(g('spread', 'away', 1, 1, -0.5), 'won');
  assert.equal(g('spread', 'home', 2, 1, -1), 'void');
  assert.equal(g('totals', 'over', 2, 1, 2.5), 'won');
  assert.equal(g('totals', 'under', 2, 1, 3), 'void');
});

test('a winning single pays stake x odds, exactly once', async () => {
  const t = await setup();
  const user = await t.addUser();
  await t.put(t.match('m1'));
  await t.bet(user, 100, [t.pick('m1', 'home', 2)]);
  assert.equal(await t.balance(user), 9900);
  await t.finish('m1', 2, 0);
  await t.finish('m1', 2, 0);
  await t.app.betting.settleMatch({ id: 'm1', status: 'finished', home: 2, away: 0 });
  assert.equal(await t.balance(user), 10100);
});

test('a combined bet waits for all legs, and void legs drop out of the price', async () => {
  const t = await setup();
  const user = await t.addUser();
  await t.put(t.match('m1'), t.match('m2'));
  await t.bet(user, 100, [t.pick('m1', 'home', 2), t.pick('m2', 'away', 4)]);
  await t.finish('m1', 1, 0);
  assert.equal(await t.balance(user), 9900);
  await t.finish('m2', null, null, 'cancelled');
  assert.equal(await t.balance(user), 10100);
});

test('a lost leg loses the combined bet immediately', async () => {
  const t = await setup();
  const user = await t.addUser();
  await t.put(t.match('m1'), t.match('m2'));
  await t.bet(user, 100, [t.pick('m1', 'home', 2), t.pick('m2', 'away', 4)]);
  await t.finish('m1', 0, 1);
  assert.equal((await t.app.betting.forUser(user.id))[0].status, 'lost');
  await t.finish('m2', 0, 1);
  assert.equal(await t.balance(user), 9900);
});

test('rejects changed prices, moved lines, closed matches and bad input without charging', async () => {
  const t = await setup();
  const user = await t.addUser();
  await t.put(t.match('m1'), t.match('late', { startsAt: Date.now() - 1000 }), t.match('stale', { status: 'live', oddsAt: Date.now() - 3_600_000 }));
  await assert.rejects(() => t.bet(user, 100, [t.pick('m1', 'home', 2.5)]), /تغيرت الأسعار/);
  await assert.rejects(() => t.bet(user, 100, [t.pick('m1', 'over', 1.9, 'totals', 3.5)]), /تغيرت الأسعار/);
  await assert.rejects(() => t.bet(user, 100, [t.pick('late', 'home', 2)]), /مغلق/);
  await assert.rejects(() => t.bet(user, 100, [t.pick('stale', 'home', 2)]), /مغلق/);
  await assert.rejects(() => t.bet(user, 100, [t.pick('m1', 'line', 2.5, 'totals', 2.5)]), /مغلق/);
  await assert.rejects(() => t.bet(user, 100, [t.pick('m1', 'home', 2), t.pick('m1', 'over', 1.9, 'totals', 2.5)]), /المباراة نفسها/);
  for (const stake of [-5, 0, 'x', NaN, 1e9]) await assert.rejects(() => t.bet(user, stake, [t.pick('m1', 'home', 2)]));
  await assert.rejects(() => t.bet(user, 20_000, [t.pick('m1', 'home', 2)]), /غير كافٍ/);
  assert.equal(await t.balance(user), 10_000);
});

test('repeating a request does not bet twice; singles charge per selection', async () => {
  const t = await setup();
  const user = await t.addUser();
  await t.put(t.match('m1'), t.match('m2'));
  const both = [t.pick('m1', 'home', 2), t.pick('m2', 'home', 2)];
  await t.bet(user, 100, both, { mode: 'single', requestId: 'same-request' });
  await t.bet(user, 100, both, { mode: 'single', requestId: 'same-request' });
  assert.equal(await t.balance(user), 9800);
});

test('ledger always adds up to the balance', async () => {
  const t = await setup();
  const user = await t.addUser();
  for (let i = 0; i < 50; i++) await t.app.games.play(user.id, 'dice', { stake: 10, chance: 50 });
  const { sum } = await t.db.get('SELECT SUM(amount) AS sum FROM transactions WHERE user_id = $1', user.id);
  assert.equal(sum / 100, await t.balance(user));
});

test('games return about 97%', () => {
  const inputs = { rocket: { target: 2 }, dice: { chance: 50 }, penalty: { corner: 'left' } };
  for (const [name, input] of Object.entries(inputs)) {
    let back = 0;
    for (let i = 0; i < 100_000; i++) back += games[name](input, randomInt).multiplier;
    assert.ok(Math.abs(back / 100_000 - 0.97) < 0.02, `${name}: ${back / 100_000}`);
  }
});

test('parallel requests cannot overspend or bet twice', async () => {
  const t = await setup();
  const user = await t.addUser();
  await t.put(t.match('m1'));
  const same = () => t.bet(user, 100, [t.pick('m1', 'home', 2)], { requestId: 'same-request' });
  await Promise.all([same(), same(), same()]);
  assert.equal(await t.balance(user), 9900);
  const results = await Promise.allSettled([1, 2, 3].map(() => t.bet(user, 6000, [t.pick('m1', 'home', 2)])));
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(await t.balance(user), 3900);
});

test('a restart keeps matches and bets, and pays results the old process missed', async () => {
  const t = await setup();
  const user = await t.addUser();
  await t.put(t.match('m1'));
  await t.bet(user, 100, [t.pick('m1', 'home', 2)]);
  await t.db.run("UPDATE matches SET status = 'finished', home_score = 1, away_score = 0, finished_at = $1", Date.now());
  const next = createApp(t.db);
  await next.matches.load();
  assert.equal(next.matches.find('m1').homeScore, 1);
  await next.betting.sweep();
  await next.betting.sweep();
  assert.equal(await t.balance(user), 10_100);
});
