import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import {
  PAYLINES,
  PAYVALUES,
  createPhaserSlots,
  evaluate,
  generateGrid,
} from '../src/games/phaser-slots.js';

test('phaser slots paytable returns about 96% over time', () => {
  const rtp = PAYVALUES.reduce(
    (sum, [p3, p4, p5]) => sum + p3 * 0.0009 + p4 * 0.00009 + p5 * 0.00001,
    0,
  );
  assert.ok(rtp > 0.95 && rtp < 0.98, `RTP ${rtp}`);
  assert.equal(PAYLINES.length, 20);
  for (const line of PAYLINES) assert.equal(line.length, 5);
});

test('phaser slots evaluate pays winning lines from the left', () => {
  const full = generateGrid(() => 0);
  const five = evaluate(full, 1, 10);
  assert.equal(five.winningLines.length, 1);
  assert.deepEqual(five.winningLines[0], { line: 1, symbol: 0, count: 5, payout: 700 * 10 * 100 });
  assert.equal(five.payout, 700 * 10 * 100);

  // Payline 1 is the middle row: three matching symbols then a different one.
  const grid = [
    [9, 0, 9],
    [9, 0, 9],
    [9, 0, 9],
    [9, 4, 9],
    [9, 4, 9],
  ];
  const three = evaluate(grid, 1, 10);
  assert.equal(three.winningLines.length, 1);
  assert.deepEqual(three.winningLines[0], { line: 1, symbol: 0, count: 3, payout: 350 * 10 * 100 });

  // Two matching symbols pay nothing.
  const two = evaluate([
    [9, 0, 9],
    [9, 0, 9],
    [9, 3, 9],
    [9, 4, 9],
    [9, 4, 9],
  ], 1, 10);
  assert.equal(two.payout, 0);
});

test('phaser slots spin deducts the stake, pays the win and records the round', async () => {
  const { app, db, addUser } = await setup();
  const user = await addUser();
  const start = user.balance;
  const slots = createPhaserSlots(db, app.wallet, app.auth, app.referrals, () => 0);

  const res = await slots.spin(user.id, { coin: 10, lines: 1 });
  assert.equal(res.demo, false);
  assert.equal(res.stake, 1000);
  assert.equal(res.payout, 700 * 10 * 100);
  assert.equal(res.winningLines.length, 1);
  const fresh = await app.auth.userById(user.id);
  assert.equal(fresh.balance, start - 1000 + res.payout);
  assert.equal(res.balance, fresh.balance);

  const round = await db.get(
    'SELECT game, stake, payout FROM game_rounds WHERE user_id = $1 AND game = $2',
    user.id, 'phaser_slots',
  );
  assert.equal(Number(round.stake), 1000);
  assert.equal(Number(round.payout), res.payout);
});

test('phaser slots spin loses the stake when no line wins', async () => {
  const { app, db, addUser } = await setup();
  const user = await addUser();
  const start = user.balance;
  // One symbol per reel for the middle row: 0, 1, 0, 1, 0 → no three in a row.
  const middle = [0, 1, 0, 1, 0];
  let i = 0;
  const rng = () => {
    const reel = Math.floor(i / 3);
    const row = i % 3;
    i++;
    return row === 1 ? middle[reel] : 9;
  };
  const slots = createPhaserSlots(db, app.wallet, app.auth, app.referrals, rng);

  const res = await slots.spin(user.id, { coin: 10, lines: 1 });
  assert.equal(res.payout, 0);
  assert.equal(res.winningLines.length, 0);
  assert.equal((await app.auth.userById(user.id)).balance, start - 1000);
});

test('phaser slots demo spin does not touch the wallet or game rounds', async () => {
  const { app, db, addUser } = await setup();
  const user = await addUser();
  const start = user.balance;
  const slots = createPhaserSlots(db, app.wallet, app.auth, app.referrals, () => 0);

  const res = await slots.spin(user.id, { coin: 50, lines: 20, demo: true });
  assert.equal(res.demo, true);
  assert.equal(res.balance, null);
  assert.equal(res.stake, 50 * 20 * 100);
  assert.equal(res.payout, 20 * 700 * 50 * 100);
  assert.equal((await app.auth.userById(user.id)).balance, start);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM game_rounds')).n, 0);
});

test('phaser slots spin rejects a bad coin or line count', async () => {
  const { app, db, addUser } = await setup();
  const user = await addUser();
  const slots = createPhaserSlots(db, app.wallet, app.auth, app.referrals, () => 0);
  await assert.rejects(() => slots.spin(user.id, { coin: 15, lines: 1 }), { status: 400 });
  await assert.rejects(() => slots.spin(user.id, { coin: 10, lines: 0 }), { status: 400 });
  await assert.rejects(() => slots.spin(user.id, { coin: 10, lines: 21 }), { status: 400 });
  await assert.rejects(() => slots.spin(user.id, { coin: 10, lines: 1.5 }), { status: 400 });
});
