import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';

const wager = (t, user, amount, id) => t.app.referrals.onWager(user.id, amount * 100, 'bet', id);
const dash = (t, user) => t.app.referrals.dashboard(user.id);

test('pays three levels, and nobody beyond', async () => {
  const t = await setup();
  const [a] = [await t.addUser()];
  const b = await t.addUser(a.referralCode);
  const c = await t.addUser(b.referralCode);
  const d = await t.addUser(c.referralCode);
  const e = await t.addUser(d.referralCode);
  await wager(t, e, 900, 1);
  assert.equal((await dash(t, d)).total, 900);  // 1%
  assert.equal((await dash(t, c)).total, 450);  // 0.5%
  assert.equal((await dash(t, b)).total, 225);  // 0.25%
  assert.equal((await dash(t, a)).total, 0);
  assert.deepEqual((await dash(t, a)).levels.map((l) => l.members), [1, 1, 1]);
});

test('friend bonus is paid once, only after enough play', async () => {
  const t = await setup();
  const a = await t.addUser();
  const b = await t.addUser(a.referralCode);
  assert.equal(await t.balance(b), 10_500);
  await wager(t, b, 999, 1);
  assert.equal((await dash(t, a)).qualified, 0);
  await wager(t, b, 1, 2);
  await wager(t, b, 5000, 3);
  assert.equal((await dash(t, a)).qualified, 1);
  assert.equal((await dash(t, a)).recent.filter((r) => r.kind === 'signup').length, 1);
});

test('the same bet never pays twice', async () => {
  const t = await setup();
  const a = await t.addUser();
  const b = await t.addUser(a.referralCode);
  await wager(t, b, 100, 7);
  await wager(t, b, 100, 7);
  assert.equal((await dash(t, a)).total, 100);
});

test('five qualified friends reach silver, its rate and its reward', async () => {
  const t = await setup();
  const a = await t.addUser();
  for (let i = 0; i < 5; i++) await wager(t, await t.addUser(a.referralCode), 1000, `q${i}`);
  const d = await dash(t, a);
  assert.equal(d.tier.key, 'silver');
  assert.equal(d.levels[0].rate, 125);
  // 5 friend bonuses + silver reward + commissions (4 at 1%, the fifth at 1.25%)
  assert.equal(d.total, 5 * 50_000 + 250_000 + 4 * 1000 + 1250);
});

test('mass signups from one address are held and earn nothing', async () => {
  const t = await setup();
  const a = await t.addUser();
  const users = [];
  for (let i = 0; i < 4; i++) users.push(await t.addUser(a.referralCode, '9.9.9.9'));
  assert.equal(await t.balance(users[3]), 10_000);
  await wager(t, users[3], 5000, 1);
  assert.equal((await dash(t, a)).total, 0);
  assert.equal((await dash(t, a)).members.filter((m) => m.status === 'review').length, 1);
});

test('claim moves earnings to the wallet once', async () => {
  const t = await setup();
  const a = await t.addUser();
  const b = await t.addUser(a.referralCode);
  await assert.rejects(() => t.app.referrals.claim(a.id), /الحد الأدنى/);
  await wager(t, b, 1000, 1);
  await t.app.referrals.claim(a.id);
  assert.equal(await t.balance(a), 10_510);
  await assert.rejects(() => t.app.referrals.claim(a.id));
});

test('custom code: once, unique, and usable', async () => {
  const t = await setup();
  const [a, b] = [await t.addUser(), await t.addUser()];
  await t.app.referrals.customizeCode(a.id, 'setif19');
  await assert.rejects(() => t.app.referrals.customizeCode(a.id, 'OTHER1'), /مرة واحدة/);
  await assert.rejects(() => t.app.referrals.customizeCode(b.id, 'SETIF19'), /محجوز/);
  await t.addUser('Setif19');
  assert.equal((await dash(t, a)).signups, 1);
  await assert.rejects(t.addUser('NOPE99'), /غير موجود/);
});

test('clicks are unique per visitor per day', async () => {
  const t = await setup();
  const a = await t.addUser();
  for (const ip of ['1', '1', '2']) await t.app.referrals.trackClick(a.referralCode, ip);
  assert.equal((await dash(t, a)).clicks, 2);
});
