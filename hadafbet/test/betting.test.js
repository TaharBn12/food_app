import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { createApp } from '../src/app.js';
import { randomInt } from 'node:crypto';
import { gradeSelection } from '../src/shared/bets.js';
import { deriveMarkets } from '../src/shared/markets.js';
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
  assert.equal(g('double_chance', '1X', 1, 1), 'won');
  assert.equal(g('double_chance', '12', 1, 1), 'lost');
  assert.equal(g('double_chance', 'X2', 0, 1), 'won');
  assert.equal(g('draw_no_bet', 'home', 1, 1), 'void');
  assert.equal(g('draw_no_bet', 'home', 2, 0), 'won');
  assert.equal(g('btts', 'yes', 2, 1), 'won');
  assert.equal(g('btts', 'no', 2, 1), 'lost');
});

test('football result prices derive double chance, draw no bet, totals and both teams to score', () => {
  const markets = { h2h: { home: 2, draw: 3.2, away: 3.8 } };
  const d = deriveMarkets(markets, 'football');
  assert.ok(d.double_chance['1X'] > 1 && d.double_chance['1X'] < 2);
  assert.ok(d.double_chance['12'] > 1 && d.double_chance.X2 > 1);
  assert.ok(d.draw_no_bet.home > 1 && d.draw_no_bet.away > 1);
  assert.equal(d.totals.line, 2.5);
  assert.ok(d.totals.over > 1 && d.totals.under > 1);
  assert.ok(d.btts.yes > 1 && d.btts.no > 1);
  const given = { h2h: { home: 2, draw: 3.2, away: 3.8 }, totals: { line: 3.5, over: 2.1, under: 1.7 } };
  assert.equal(deriveMarkets(given, 'football').totals.line, 3.5);
  assert.deepEqual(deriveMarkets({ h2h: { home: 1.5, away: 2.5 } }, 'basketball'), { h2h: { home: 1.5, away: 2.5 } });
});

test('the bonus account pays only for a 3-match slip at 1.40+, on result or double chance', async () => {
  const t = await setup();
  const user = await t.addUser();
  await t.app.wallet.move(user.id, 100_000, 'deposit_bonus', 'test-bonus', 'bonus');
  await t.put(t.match('m1'), t.match('m2'), t.match('m3'), t.match('m4', { markets: { h2h: { home: 1.3, draw: 5, away: 8 } } }));
  const good = [t.pick('m1', 'home', 2), t.pick('m2', 'home', 2), t.pick('m3', 'home', 2)];
  await assert.rejects(() => t.bet(user, 100, good.slice(0, 2), { useBonus: true }), /3 مباريات/);
  await assert.rejects(() => t.bet(user, 100, [t.pick('m1', 'home', 2), t.pick('m2', 'home', 2), t.pick('m4', 'home', 1.3)], { useBonus: true }), /سعر 1.4/);
  await assert.rejects(() => t.bet(user, 100, [t.pick('m1', 'home', 2), t.pick('m2', 'home', 2), t.pick('m3', 'over', 1.9, 'totals', 2.5)], { useBonus: true }), /نتيجة المباراة/);
  await assert.rejects(() => t.bet(user, 100, good, { mode: 'single', useBonus: true }), /3 مباريات/);
  await t.bet(user, 100, good, { useBonus: true });
  assert.equal(await t.balance(user), 10_000);
  assert.equal((await t.app.auth.userById(user.id)).bonusBalance, 90_000);
  await t.finish('m1', 1, 0);
  await t.finish('m2', 1, 0);
  await t.finish('m3', 1, 0);
  await t.app.betting.sweep();
  assert.equal(await t.balance(user), 10_800); // 100 x 2 x 2 x 2 = 800 DZD profit
  assert.equal((await t.app.auth.userById(user.id)).bonusBalance, 90_000);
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
  for (let i = 0; i < 50; i++) await t.app.games.play(user.id, 'dice', { stake: 10, pick: 'under' });
  const { sum } = await t.db.get('SELECT SUM(amount) AS sum FROM transactions WHERE user_id = $1', user.id);
  assert.equal(sum / 100, await t.balance(user));
});

test('games return about 97%', () => {
  const inputs = { dice: { pick: 'seven' }, penalty: { corner: 'left' } };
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
