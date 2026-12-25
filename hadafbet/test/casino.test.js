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
test('casino launchGame passes demo mode without user or token', async () => {
  const { createCasino } = await import('../src/casino.js');
  const calls = [];
  const adapter = { launchGame: async (args) => { calls.push(args); return { url: 'https://game.example/play' }; } };
  const casino = createCasino(null, null, null, adapter);

  const real = await casino.launchGame({ id: 5 }, { gameCode: 'g1', platform: 'GPL_MOBILE' });
  assert.equal(real.url, 'https://game.example/play');
  assert.equal(calls[0].user, 'u-5');
  assert.equal(calls[0].token, 'u-5');
  assert.equal(calls[0].platform, 'GPL_MOBILE');
  assert.equal(calls[0].demo, false);

  await casino.launchGame({ id: 5 }, { gameCode: 'g1', demo: true });
  assert.equal(calls[1].demo, true);
  assert.equal('user' in calls[1], false);
  assert.equal('token' in calls[1], false);
});

test('hub88 demo launch sends currency XXX and leaves out user and token', async () => {
  const http = await import('node:http');
  const { createHub88 } = await import('../src/casino/hub88.js');
  let body;
  const server = http.createServer((req, res) => {
    let data = '';
    req.on('data', (chunk) => { data += chunk; });
    req.on('end', () => {
      body = JSON.parse(data);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ url: 'https://game.example/x' }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const hub = createHub88({ baseUrl: `http://127.0.0.1:${server.address().port}`, operatorId: '123' });
  try {
    const real = await hub.launchGame({ user: 'u-5', gameCode: 'g1', currency: 'DZD', token: 'u-5' });
    assert.equal(real.url, 'https://game.example/x');
    assert.equal(body.user, 'u-5');
    assert.equal(body.currency, 'DZD');
    assert.equal(body.game_currency, 'DZD');

    await hub.launchGame({ gameCode: 'g1', demo: true });
    assert.equal(body.currency, 'XXX');
    assert.equal(body.game_currency, 'XXX');
    assert.equal('user' in body, false);
    assert.equal('token' in body, false);
  } finally {
    server.close();
  }
});
