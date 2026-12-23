import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { setup } from './helpers.js';
import { createCrashGame } from '../src/crash.js';
import { CRASH, crashPoint, multiplierAt, sha256, timeFor } from '../src/shared/crash.js';

/** A round with a hand-driven clock and a chosen crash point. */
async function table(at) {
  const t = await setup();
  let clock = 1_000_000, pending = null;
  const events = [];
  const game = createCrashGame(t.db, t.app.wallet, t.app.referrals, {
    point: async () => at, now: () => clock, emit: (s) => events.push(s),
    setTimer: (run, ms) => (pending = { run, at: clock + ms }), clearTimer: () => { pending = null; },
  });
  /** Moves the clock forward, running the timers that fall due. */
  const pass = async (ms) => {
    const end = clock + ms;
    while (pending && pending.at <= end) {
      const { run, at: due } = pending;
      pending = null;
      clock = due;
      run();
      await game.settled();
    }
    clock = end;
  };
  await game.start();
  return { ...t, game, pass, events };
}

test('crash points are fixed by the seed and pay back about 97%', async () => {
  let back = 0;
  for (let i = 0; i < 20_000; i++) back += (await crashPoint(randomBytes(32).toString('hex'))) >= 2 ? 2 : 0;
  assert.ok(Math.abs(back / 20_000 - 0.97) < 0.03, String(back / 20_000));
  assert.equal(await crashPoint('abc'), await crashPoint('abc'));
  assert.equal(multiplierAt(timeFor(2)), 2);
});

test('cash out before the crash wins, staying loses, and the seed is revealed after', async () => {
  const { game, pass, addUser, balance, events, db } = await table(3);
  const a = await addUser(), b = await addUser();
  await game.bet(a, { slot: 0, stake: 100 });
  await game.bet(b, { slot: 0, stake: 100 });
  assert.equal(events.at(-1).seed, undefined);
  assert.equal(events.at(-1).crash, undefined);
  await pass(CRASH.betting + timeFor(2));
  await game.cashOut(a, { slot: 0 });
  assert.equal(await balance(a), 10_100);
  await pass(timeFor(3) - timeFor(2) + 5);
  const end = game.state();
  assert.equal(end.phase, 'crashed');
  assert.equal(end.crash, 3);
  assert.equal(await sha256(end.seed), end.hash);
  assert.equal(await balance(b), 9900);
  await assert.rejects(() => game.cashOut(b, { slot: 0 }));
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM crash_bets')).n, 0);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM game_rounds')).n, 2);
});

test('automatic cash-out pays at its target, also when it equals the crash point', async () => {
  const { game, pass, addUser, balance } = await table(2.5);
  const a = await addUser();
  await game.bet(a, { slot: 0, stake: 100, auto: 1.5 });
  await game.bet(a, { slot: 1, stake: 100, auto: 2.5 });
  await pass(CRASH.betting + timeFor(1.5) + 1);
  assert.equal(await balance(a), 9950);
  await pass(timeFor(2.5));
  assert.equal(await balance(a), 10_200);
});

test('bets are taken only before take-off, once per slot, and can be cancelled then', async () => {
  const { game, pass, addUser, balance } = await table(5);
  const a = await addUser();
  const both = await Promise.allSettled([game.bet(a, { slot: 0, stake: 100 }), game.bet(a, { slot: 0, stake: 100 })]);
  assert.deepEqual(both.map((r) => r.status), ['fulfilled', 'rejected']);
  await game.cancel(a, { slot: 0 });
  assert.equal(await balance(a), 10_000);
  await game.bet(a, { slot: 1, stake: 100 });
  await assert.rejects(async () => game.bet(a, { slot: 2, stake: 100 }));
  await assert.rejects(async () => game.bet(a, { slot: 0, stake: 100, auto: 1 }));
  await pass(CRASH.betting);
  await assert.rejects(() => game.bet(a, { slot: 0, stake: 100 }));
  await assert.rejects(() => game.cancel(a, { slot: 1 }));
});

test('a restart returns the stakes of the unfinished round', async () => {
  const { game, addUser, balance, app } = await table(5);
  const a = await addUser();
  await game.bet(a, { slot: 0, stake: 100 });
  await app.crash.refund();
  await app.crash.refund();
  assert.equal(await balance(a), 10_000);
});

test('a player’s name is not shown in full to others', async () => {
  const { game, addUser } = await table(5);
  const a = await addUser();
  await game.bet(a, { slot: 0, stake: 100 });
  assert.notEqual(game.state().bets[0].name, a.username);
});
