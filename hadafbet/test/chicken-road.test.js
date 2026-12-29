import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { createChickenRoad, publicRound } from '../src/games/chicken-road.js';
import { DIFFICULTIES, LANES, multipliersFor, payoutFor } from '../src/shared/chicken-road.js';

/** rng that returns the given values in order, then 99 (no collision). */
const sequence = (...values) => { let i = 0; return () => (i < values.length ? values[i++] : 99); };

test('chicken road multipliers rise with each lane and stay near 98% RTP', () => {
  for (const { chance } of Object.values(DIFFICULTIES)) {
    const list = multipliersFor(chance);
    assert.equal(list.length, LANES);
    for (let i = 1; i < list.length; i++) assert.ok(list[i] > list[i - 1]);
    // Fair value of cashing out at lane k: (1 - p)^k * multiplier = RTP.
    for (const k of [1, 3, 6]) assert.ok(Math.abs((1 - chance / 100) ** k * list[k - 1] - 0.98) < 0.01);
  }
});

test('chicken road step crosses a lane, cashout pays and records the round', async () => {
  const { app, db, addUser } = await setup();
  const user = await addUser();
  const start = user.balance;
  const stake = 1000; // 10 DZD
  const game = createChickenRoad(db, app.wallet, app.auth, app.referrals, () => 99);

  const opened = await game.start(user.id, { stake: 10, difficulty: 'easy' });
  assert.equal(opened.round.active, true);
  assert.equal(opened.round.step, 0);
  assert.equal(opened.balance, start - stake);
  assert.equal('hits' in opened.round, false);
  await assert.rejects(() => game.start(user.id, { stake: 10, difficulty: 'easy' }), /جولة جارية/);
  await assert.rejects(() => game.cashout(user.id), /طريقًا واحدًا/);

  const one = await game.step(user.id);
  assert.equal(one.round.active, true);
  assert.equal(one.round.step, 1);
  const two = await game.step(user.id);
  assert.equal(two.round.step, 2);

  const done = await game.cashout(user.id);
  const payout = payoutFor(stake, multipliersFor(12)[1]);
  assert.equal(done.round.active, false);
  assert.equal(done.round.result, 'cashed');
  assert.equal(done.round.payout, payout);
  assert.equal(done.balance, start - stake + payout);
  assert.equal((await game.state(user.id)).round, null);
  const round = await db.get('SELECT stake, payout FROM game_rounds WHERE user_id = $1 AND game = $2', user.id, 'chicken-road');
  assert.equal(Number(round.stake), stake);
  assert.equal(Number(round.payout), payout);
});

test('chicken road collision loses the stake and ends the round', async () => {
  const { app, db, addUser } = await setup();
  const user = await addUser();
  const start = user.balance;
  // First lane is safe, second lane is a collision.
  const game = createChickenRoad(db, app.wallet, app.auth, app.referrals, sequence(99, 0));
  await game.start(user.id, { stake: 10, difficulty: 'easy' });
  assert.equal((await game.step(user.id)).round.active, true);
  const lost = await game.step(user.id);
  assert.equal(lost.round.active, false);
  assert.equal(lost.round.result, 'lost');
  assert.equal(lost.round.hitAt, 2);
  assert.equal(lost.round.payout, 0);
  assert.equal(lost.balance, start - 1000);
  await assert.rejects(() => game.step(user.id), /لا توجد جولة جارية/);
  const round = await db.get('SELECT payout FROM game_rounds WHERE user_id = $1 AND game = $2', user.id, 'chicken-road');
  assert.equal(Number(round.payout), 0);
});

test('chicken road rejects a bad stake, difficulty or custom chance', async () => {
  const { app, db, addUser } = await setup();
  const user = await addUser();
  const game = createChickenRoad(db, app.wallet, app.auth, app.referrals, () => 99);
  await assert.rejects(() => game.start(user.id, { stake: 5, difficulty: 'easy' }), { status: 400 });
  await assert.rejects(() => game.start(user.id, { stake: 10, difficulty: 'insane' }), { status: 400 });
  await assert.rejects(() => game.start(user.id, { stake: 10, difficulty: 'custom', chance: 1 }), { status: 400 });
  await assert.rejects(() => game.start(user.id, { stake: 10, difficulty: 'custom', chance: 80 }), { status: 400 });
  const ok = await game.start(user.id, { stake: 10, difficulty: 'custom', chance: 25 });
  assert.equal(ok.round.chance, 25);
});

test('chicken road finished round shows its result and hides lane data while active', () => {
  const active = { stake: 1000, difficulty: 'easy', chance: 12, step: 2, lanes: 15, multipliers: [1.12], hits: [false, false], status: 'active' };
  assert.equal(JSON.stringify(publicRound(active)).includes('hits'), false);
  const done = { ...active, status: 'done', result: 'lost', hitAt: 3, payout: 0 };
  assert.equal(publicRound(done).hitAt, 3);
  assert.equal(publicRound(done).active, false);
});
