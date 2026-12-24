import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';

test('withdrawal requests hold main balance; approval and payout are separate, rejection refunds', async (t) => {
  const { app, addUser } = await setup();
  const user = await addUser();
  const before = user.balance;
  const first = await app.withdrawals.create(user.id, { amount: 1000, method: 'Baridi Mob', account: '123456789' });
  assert.ok(first.id > 0);
  assert.equal((await app.auth.userById(user.id)).balance, before - 100000);
  assert.equal((await app.withdrawals.mine(user.id))[0].status, 'pending');

  await assert.rejects(() => app.withdrawals.create(user.id, { amount: 100, method: 'Baridi Mob', account: '123456789' }), /أقل/);
  await assert.rejects(() => app.withdrawals.pay(first.id, 'boss1'), /قبول/);

  const approved = await app.withdrawals.review(first.id, true, '', 'boss1');
  assert.equal(approved.userId, user.id);
  assert.equal((await app.withdrawals.mine(user.id))[0].status, 'approved');
  assert.equal((await app.auth.userById(user.id)).balance, before - 100000);

  const paid = await app.withdrawals.pay(first.id, 'boss1');
  assert.equal(paid.userId, user.id);
  assert.equal((await app.withdrawals.mine(user.id))[0].status, 'paid');

  const second = await app.withdrawals.create(user.id, { amount: 1000, method: 'Baridi Mob', account: '123456789' });
  const rejected = await app.withdrawals.review(second.id, false, 'لا يوجد حساب', 'boss1');
  assert.equal(rejected.userId, user.id);
  assert.equal((await app.withdrawals.mine(user.id)).find((w) => w.id === second.id).status, 'rejected');
  assert.equal((await app.auth.userById(user.id)).balance, before - 100000);
  const tx = (await app.wallet.history(user.id)).find((t) => t.type === 'withdrawal_refund');
  assert.ok(tx);
});