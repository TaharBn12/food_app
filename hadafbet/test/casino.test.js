import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';

test('casino bet deducts, win credits, rollback restores, all idempotent', async () => {
  const { app, addUser } = await setup();
  const user = await addUser();
  const start = user.balance;

  const betBody = { user: String(user.id), transaction_uuid: 'bet-1', amount: 100000, currency: 'DZD', game_code: 'g', round: 'r1', request_uuid: 'req-1' };
  const bet = await app.casino.bet(betBody);
  assert.equal(bet.status, 'RS_OK');
  assert.equal((await app.auth.userById(user.id)).balance, start - 100);

  const betAgain = await app.casino.bet(betBody);
  assert.equal(betAgain.balance, bet.balance);
  assert.equal((await app.auth.userById(user.id)).balance, start - 100);

  const winBody = { user: String(user.id), transaction_uuid: 'win-1', amount: 50000, currency: 'DZD', game_code: 'g', round: 'r1', request_uuid: 'req-2', reference_transaction_uuid: 'bet-1' };
  const win = await app.casino.win(winBody);
  assert.equal(win.status, 'RS_OK');
  assert.equal((await app.auth.userById(user.id)).balance, start - 100 + 50);

  const winAgain = await app.casino.win(winBody);
  assert.equal(winAgain.balance, win.balance);
  assert.equal((await app.auth.userById(user.id)).balance, start - 100 + 50);

  const rollBody = { user: String(user.id), transaction_uuid: 'roll-1', currency: 'DZD', game_code: 'g', round: 'r1', request_uuid: 'req-3', reference_transaction_uuid: 'bet-1' };
  const rolled = await app.casino.rollback(rollBody);
  assert.equal(rolled.status, 'RS_OK');
  assert.equal((await app.auth.userById(user.id)).balance, start + 50);

  const rolledAgain = await app.casino.rollback(rollBody);
  assert.equal(rolledAgain.balance, rolled.balance);
  assert.equal((await app.auth.userById(user.id)).balance, start + 50);
});