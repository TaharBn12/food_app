import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { config } from '../src/config.js';
import { depositPoints } from '../src/shared/deposits.js';

const receipt = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
const request = (over = {}) => ({
  method: 'Baridi Mob', amount: 1000, rip: '1'.repeat(20), txid: '2'.repeat(12), receipt, ...over,
});

async function serve(t) {
  const s = await setup();
  await new Promise((r) => s.app.server.listen(0, r));
  t.after(() => { s.app.closeStreams(); s.app.server.close(); s.app.server.closeAllConnections(); });
  const base = `http://localhost:${s.app.server.address().port}`;
  const member = async (username) => {
    const made = await fetch(`${base}/api/register`, {
      method: 'POST', headers: { 'X-Requested-With': 'hadafbet' },
      body: JSON.stringify({ username, email: `${username}@test.dz`, password: 'password123', adult: true }),
    });
    const cookie = made.headers.get('set-cookie').split(';')[0];
    return async (path, body) => {
      const response = await fetch(`${base}/api/${path}`, {
        method: body ? 'POST' : 'GET', headers: { 'X-Requested-With': 'hadafbet', cookie }, body: body && JSON.stringify(body),
      });
      return { status: response.status, ...(await response.json()) };
    };
  };
  const user = await member('player1');
  const admin = await member('boss1');
  config.admins.push('boss1');
  t.after(() => config.admins.splice(config.admins.indexOf('boss1'), 1));
  return { ...s, base, user, admin, member };
}

test('a deposit request is stored, reaches the admin, and approval adds points', async (t) => {
  const { base, user, admin, member } = await serve(t);
  const before = (await user('me')).user.balance;
  const made = await user('deposits', request());
  assert.equal(made.status, 200);
  assert.ok(made.id > 0);

  const [mine] = (await user('deposits')).deposits;
  assert.equal(mine.status, 'pending');
  assert.equal(mine.amount, 100000);
  assert.equal(mine.currency, 'DZD');
  assert.equal('receipt' in mine, false);

  const [listed] = (await admin('admin/deposits')).deposits;
  assert.equal(listed.username, 'player1');
  assert.equal(listed.txid, '222222222222');
  assert.equal('receipt' in listed, false);
  assert.equal((await admin(`admin/deposits/${made.id}/receipt`)).receipt, receipt);
  assert.equal((await admin('admin/overview')).counts.pendingDeposits, 1);

  const added = depositPoints(100000, 'DZD');
  assert.equal(added, 1_000_000);
  const reviewed = await admin(`admin/deposits/${made.id}`, { approve: true });
  assert.equal(reviewed.status, 200);
  assert.equal(reviewed.points, added);
  assert.equal((await user('me')).user.balance, before + added);
  assert.equal((await user('deposits')).deposits[0].status, 'approved');

  const { transactions } = await user('wallet');
  assert.equal(transactions[0].type, 'deposit');
  assert.equal(transactions[0].amount, added);
  assert.equal((await admin(`admin/deposits/${made.id}`, { approve: true })).status, 409);

  const other = await member('player2');
  assert.equal((await other('deposits', request())).status, 409);
});

test('rejection adds nothing, and bad requests are refused', async (t) => {
  const { base, user, admin } = await serve(t);
  const before = (await user('me')).user.balance;
  const { id } = await user('deposits', request());
  const rejected = await admin(`admin/deposits/${id}`, { approve: false });
  assert.equal(rejected.status, 200);
  assert.equal(rejected.points, 0);
  assert.equal((await user('me')).user.balance, before);
  assert.equal((await user('deposits')).deposits[0].status, 'rejected');
  assert.equal((await user('deposits', request())).status, 409);

  assert.equal((await user('deposits', request({ txid: '3'.repeat(12), method: 'PayPal' }))).status, 400);
  assert.equal((await user('deposits', request({ txid: '3'.repeat(12), amount: 100 }))).status, 400);
  const dollars = await user('deposits', request({ txid: '3'.repeat(12), amount: 5, method: 'RedotPay' }));
  assert.equal(dollars.status, 200);
  assert.equal((await user('deposits', request({ txid: '3'.repeat(12), amount: 6, method: 'RedotPay' }))).status, 409);
  assert.equal((await user('deposits', request({ txid: '4'.repeat(12), rip: '123' }))).status, 400);
  assert.equal((await user('deposits', request({ txid: '12' }))).status, 400);
  assert.equal((await user('deposits', request({ txid: '5'.repeat(12), receipt: 'hello' }))).status, 400);
  assert.equal((await user('deposits', request({ txid: '6'.repeat(12), amount: 201, method: 'RedotPay' }))).status, 400);

  assert.equal((await user('admin/deposits')).status, 403);
  assert.equal((await user('admin/deposits/1/receipt')).status, 403);
  assert.equal((await user('admin/deposits/1', { approve: true })).status, 403);
  assert.equal((await fetch(`${base}/api/deposits`)).status, 401);
  assert.equal((await admin('admin/deposits/999999', { approve: true })).status, 404);
});

test('a receipt is kept as sent, and only image files are accepted', async (t) => {
  const { user, admin } = await serve(t);
  const png = await user('deposits', request({ txid: '7'.repeat(12), receipt: 'data:image/png;base64,iVBORw0KGgo=' }));
  assert.equal(png.status, 200);
  assert.equal((await user('deposits', request({ txid: '8'.repeat(12), receipt: 'data:image/svg+xml;base64,PHN2Zz4=' }))).status, 400);
  assert.equal((await user('deposits', request({ txid: '9'.repeat(12), receipt: '' }))).status, 400);
  assert.equal((await admin(`admin/deposits/${png.id}/receipt`)).receipt, 'data:image/png;base64,iVBORw0KGgo=');
});

test('pending requests are capped per player', async (t) => {
  const { user } = await serve(t);
  for (let i = 0; i < 5; i++) {
    assert.equal((await user('deposits', request({ txid: String(300000000000 + i) }))).status, 200);
  }
  assert.equal((await user('deposits', request({ txid: '400000000000' }))).status, 400);
});

test('the admin sets the payment accounts shown on the deposit page', async (t) => {
  const { base, admin } = await serve(t);
  const saved = await admin('admin/site', { depositAccounts: { 'Baridi Mob': '00799999001234567890', Unknown: 'x' } });
  assert.equal(saved.site.depositAccounts['Baridi Mob'], '00799999001234567890');
  assert.equal('Unknown' in saved.site.depositAccounts, false);
  const site = await (await fetch(`${base}/api/site`)).json();
  assert.equal(site.site.depositAccounts['Baridi Mob'], '00799999001234567890');
  assert.equal(site.site.depositAccounts.RedotPay, '');
});
