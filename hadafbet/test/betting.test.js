import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { randomInt } from 'node:crypto';
import { gradeSelection } from '../src/shared/bets.js';
import { games } from '../src/shared/games.js';

test('grades every market', () => {
  const g = (market, selection, h, a, line) => gradeSelection({ market, selection, line }, h, a);
  assert.equal(g('h2h', 'draw', 1, 1, 3), 'won');
  assert.equal(g('h2h', 'home', 1, 1, 3), 'lost');
  assert.equal(g('h2h', 'home', 1, 1, 2), 'void');
  assert.equal(g('dc', '1X', 1, 1), 'won');
  assert.equal(g('dc', '12', 1, 1), 'lost');
  assert.equal(g('totals', 'over', 2, 1, 2.5), 'won');
  assert.equal(g('totals', 'under', 2, 1, 3), 'void');
  assert.equal(g('btts', 'no', 2, 0), 'won');
});

test('a winning single pays stake x odds, exactly once', async () => {
  const t = setup();
  const user = await t.addUser();
  t.put(t.match('m1'));
  t.bet(user, 100, [t.pick('m1', 'home', 2)]);
  assert.equal(t.balance(user), 9900);
  t.finish('m1', 2, 0);
  t.finish('m1', 2, 0);
  t.app.betting.settleMatch({ id: 'm1', status: 'finished', home: 2, away: 0 });
  assert.equal(t.balance(user), 10100);
});

test('a combined bet waits for all legs, and void legs drop out of the price', async () => {
  const t = setup();
  const user = await t.addUser();
  t.put(t.match('m1'), t.match('m2'));
  t.bet(user, 100, [t.pick('m1', 'home', 2), t.pick('m2', 'away', 4)]);
  t.finish('m1', 1, 0);
  assert.equal(t.balance(user), 9900);
  t.finish('m2', null, null, 'cancelled');
  assert.equal(t.balance(user), 10100);
});

test('a lost leg loses the combined bet immediately', async () => {
  const t = setup();
  const user = await t.addUser();
  t.put(t.match('m1'), t.match('m2'));
  t.bet(user, 100, [t.pick('m1', 'home', 2), t.pick('m2', 'away', 4)]);
  t.finish('m1', 0, 1);
  assert.equal(t.app.betting.forUser(user.id)[0].status, 'lost');
  t.finish('m2', 0, 1);
  assert.equal(t.balance(user), 9900);
});

test('rejects changed prices, moved lines, closed matches and bad input without charging', async () => {
  const t = setup();
  const user = await t.addUser();
  t.put(t.match('m1'), t.match('late', { startsAt: Date.now() - 1000 }), t.match('stale', { status: 'live', oddsAt: Date.now() - 3_600_000 }));
  assert.throws(() => t.bet(user, 100, [t.pick('m1', 'home', 2.5)]), /تغيرت الأسعار/);
  assert.throws(() => t.bet(user, 100, [t.pick('m1', 'over', 1.9, 'totals', 3.5)]), /تغيرت الأسعار/);
  assert.throws(() => t.bet(user, 100, [t.pick('late', 'home', 2)]), /مغلق/);
  assert.throws(() => t.bet(user, 100, [t.pick('stale', 'home', 2)]), /مغلق/);
  assert.throws(() => t.bet(user, 100, [t.pick('m1', 'line', 2.5, 'totals', 2.5)]), /مغلق/);
  assert.throws(() => t.bet(user, 100, [t.pick('m1', 'home', 2), t.pick('m1', 'over', 1.9, 'totals', 2.5)]), /المباراة نفسها/);
  for (const stake of [-5, 0, 'x', NaN, 1e9]) assert.throws(() => t.bet(user, stake, [t.pick('m1', 'home', 2)]));
  assert.throws(() => t.bet(user, 20_000, [t.pick('m1', 'home', 2)]), /غير كافٍ/);
  assert.equal(t.balance(user), 10_000);
});

test('repeating a request does not bet twice; singles charge per selection', async () => {
  const t = setup();
  const user = await t.addUser();
  t.put(t.match('m1'), t.match('m2'));
  const both = [t.pick('m1', 'home', 2), t.pick('m2', 'home', 2)];
  t.bet(user, 100, both, { mode: 'single', requestId: 'same-request' });
  t.bet(user, 100, both, { mode: 'single', requestId: 'same-request' });
  assert.equal(t.balance(user), 9800);
});

test('ledger always adds up to the balance', async () => {
  const t = setup();
  const user = await t.addUser();
  for (let i = 0; i < 50; i++) t.app.games.play(user.id, 'dice', { stake: 10, chance: 50 });
  const { sum } = t.db.get('SELECT SUM(amount) AS sum FROM transactions WHERE user_id = ?', user.id);
  assert.equal(sum / 100, t.balance(user));
});

test('games return about 97%', () => {
  const inputs = { rocket: { target: 2 }, dice: { chance: 50 }, penalty: { corner: 'left' } };
  for (const [name, input] of Object.entries(inputs)) {
    let back = 0;
    for (let i = 0; i < 100_000; i++) back += games[name](input, randomInt).multiplier;
    assert.ok(Math.abs(back / 100_000 - 0.97) < 0.02, `${name}: ${back / 100_000}`);
  }
});
