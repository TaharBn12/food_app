import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { setup } from './helpers.js';

const operatorKeys = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const hubKeys = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
process.env.HUB88_OPERATOR_ID = '1';
process.env.HUB88_PRIVATE_KEY = operatorKeys.privateKey.export({ type: 'pkcs1', format: 'pem' }).toString();
process.env.HUB88_HUB_PUBLIC_KEY = hubKeys.publicKey.export({ type: 'spki', format: 'pem' }).toString();
process.env.HUB88_BASE_URL = 'https://api.stage.hub88.io';

function sign(privateKey, body) {
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(body);
  signer.end();
  return signer.sign(privateKey, 'base64');
}

test('configured callbacks reject invalid signatures', async () => {
  const { app, addUser } = await setup();
  const user = await addUser();
  const server = app.server;
  await new Promise((resolve, reject) => server.listen(0, (err) => (err ? reject(err) : resolve())));
  const port = server.address().port;
  const body = JSON.stringify({ user: String(user.id), transaction_uuid: 'bad-sig', amount: 1000, currency: 'DZD', request_uuid: 'r1' });
  const noSig = await fetch(`http://127.0.0.1:${port}/api/casino/wallet/transaction/bet`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
  assert.equal(noSig.status, 403);
  const badSig = await fetch(`http://127.0.0.1:${port}/api/casino/wallet/transaction/bet`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Hub88-Signature': 'not-a-valid-signature' }, body });
  assert.equal(badSig.status, 403);
  await new Promise((resolve) => server.close(resolve));
});

test('configured callbacks are idempotent on retry', async () => {
  const { app, addUser } = await setup();
  const user = await addUser();
  const start = user.balance;
  const server = app.server;
  await new Promise((resolve, reject) => server.listen(0, (err) => (err ? reject(err) : resolve())));
  const port = server.address().port;
  const betBody = { user: String(user.id), transaction_uuid: 'cfg-bet-1', amount: 100000, currency: 'DZD', game_code: 'g', round: 'r1', request_uuid: 'r2' };
  const raw = JSON.stringify(betBody);
  const signature = sign(hubKeys.privateKey, raw);
  const first = await fetch(`http://127.0.0.1:${port}/api/casino/wallet/transaction/bet`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Hub88-Signature': signature }, body: raw });
  assert.equal(first.status, 200);
  const firstJson = await first.json();
  const second = await fetch(`http://127.0.0.1:${port}/api/casino/wallet/transaction/bet`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Hub88-Signature': signature }, body: raw });
  assert.equal(second.status, 200);
  const secondJson = await second.json();
  assert.equal(secondJson.balance, firstJson.balance);
  assert.equal((await app.auth.userById(user.id)).balance, start - 100);
  await new Promise((resolve) => server.close(resolve));
});