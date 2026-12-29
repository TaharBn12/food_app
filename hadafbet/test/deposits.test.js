import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { config } from '../src/config.js';
import { depositCredit } from '../src/shared/deposits.js';

let picture = 0;
// Every request gets its own picture unless the test sends the same one twice on purpose.
const newReceipt = () => `data:image/jpeg;base64,${Buffer.from(`receipt-${++picture}`).toString('base64')}`;
const request = (over = {}) => ({
  method: 'Baridi Mob', amount: 1000, rip: '1'.repeat(20), txid: '2'.repeat(12), receipt: newReceipt(), ...over,
});

async function serve(t, options) {
  const s = await setup(options);
  await new Promise((r) => s.app.server.listen(0, r));
  t.after(() => { s.app.closeStreams(); s.app.server.close(); s.app.server.closeAllConnections(); });
  const base = `http://localhost:${s.app.server.address().port}`;
  const member = async (username) => {
    const made = await fetch(`${base}/api/register`, {
      method: 'POST', headers: { 'X-Requested-With': 'hadafbet' },
      body: JSON.stringify({ username, email: `${username}@test.dz`, password: 'password123', confirmPassword: 'password123', firstName: 'Test', lastName: 'User', phone: '0550000000', city: 'Algiers', adult: true }),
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

test('a deposit request is stored, reaches the admin, and approval adds money and the first bonus', async (t) => {
  const { user, admin, member } = await serve(t);
  const before = (await user('me')).user;
  const sent = request();
  const made = await user('deposits', sent);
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
  assert.equal((await admin(`admin/deposits/${made.id}/receipt`)).receipt, sent.receipt);
  assert.equal((await admin('admin/overview')).counts.pendingDeposits, 1);

  const added = depositCredit(100000, 'DZD');
  assert.equal(added, 100000);
  const reviewed = await admin(`admin/deposits/${made.id}`, { approve: true });
  assert.equal(reviewed.status, 200);
  assert.equal(reviewed.points, added);
  assert.equal(reviewed.bonus, added);
  const after = (await user('me')).user;
  assert.equal(after.balance, before.balance + added);
  assert.equal(after.bonusBalance, before.bonusBalance + added);
  assert.equal((await user('deposits')).deposits[0].status, 'approved');
  assert.equal((await user('deposits')).deposits[0].bonus, added);
  const { notices } = await user('messages');
  assert.equal(notices.length, 1);
  assert.match(notices[0].title, /طلب الإيداع/);
  assert.match(notices[0].body, /قُبل/);
  assert.equal(notices[0].link, 'deposit.html');
  assert.equal((await user('me')).user.unread, 1);
  await user('messages/read', {});
  assert.equal((await user('me')).user.unread, 0);
  const reviewedRow = (await admin('admin/deposits')).deposits.find((d) => d.id === made.id);
  assert.equal(reviewedRow.reviewed_by, 'boss1');
  assert.ok(reviewedRow.reviewed_at > 0);

  const { transactions } = await user('wallet');
  assert.equal(transactions.find((t) => t.type === 'deposit').amount, added);
  assert.equal(transactions.find((t) => t.type === 'deposit_bonus').bucket, 'bonus');
  assert.equal((await admin(`admin/deposits/${made.id}`, { approve: true })).status, 409);

  const other = await member('player2');
  assert.equal((await other('deposits', request())).status, 409);
});

test('rejection adds nothing, explains why in a message, and bad requests are refused', async (t) => {
  const { base, user, admin } = await serve(t);
  const before = (await user('me')).user.balance;
  const { id } = await user('deposits', request());
  assert.equal((await admin(`admin/deposits/${id}`, { approve: false })).status, 400);
  const rejected = await admin(`admin/deposits/${id}`, { approve: false, note: 'الوصل غير واضح' });
  assert.equal(rejected.status, 200);
  assert.equal(rejected.points, 0);
  assert.equal((await user('me')).user.balance, before);
  const [mine] = (await user('deposits')).deposits;
  assert.equal(mine.status, 'rejected');
  assert.equal(mine.review_note, 'الوصل غير واضح');
  assert.equal((await admin('admin/deposits')).deposits[0].review_note, 'الوصل غير واضح');
  const { notices } = await user('messages');
  assert.match(notices[0].body, /الوصل غير واضح/);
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

test('the same receipt picture cannot be used in a second request', async (t) => {
  const { user, member } = await serve(t);
  const picture = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==';
  assert.equal((await user('deposits', request({ txid: '511111111111', receipt: picture }))).status, 200);
  const again = await user('deposits', request({ txid: '522222222222', receipt: picture }));
  assert.equal(again.status, 409);
  assert.equal(again.field, 'receipt');
  const other = await member('player2');
  const copied = await other('deposits', request({ txid: '533333333333', receipt: picture }));
  assert.equal(copied.status, 409);
  assert.equal(copied.field, 'receipt');
  assert.equal((await user('deposits', request({ txid: '544444444444' }))).status, 200);
});

test('receipt pictures are stored outside the database when storage is set', async (t) => {
  const saved = [];
  const store = {
    enabled: true,
    put: async (dataUrl, hash) => { saved.push(hash); return `supabase:${hash}.png`; },
    get: async () => 'data:image/png;base64,AAAA',
  };
  const { user, admin, db } = await serve(t, { receipts: store });
  const made = await user('deposits', request({ txid: '611111111111' }));
  assert.equal(made.status, 200);
  const row = await db.get('SELECT receipt FROM deposits WHERE id = $1', made.id);
  assert.match(row.receipt, /^supabase:[a-f0-9]{64}\.png$/);
  assert.deepEqual(saved, [row.receipt.slice('supabase:'.length, -'.png'.length)]);
  assert.equal((await admin(`admin/deposits/${made.id}/receipt`)).receipt, 'data:image/png;base64,AAAA');
});

test('the admin filters, searches and sorts deposit requests', async (t) => {
  const { user, admin } = await serve(t);
  const first = await user('deposits', request({ txid: '711111111111' }));
  const second = await user('deposits', request({ txid: '722222222222', method: 'RedotPay', amount: 10 }));
  const pending = await admin('admin/deposits?status=pending');
  assert.deepEqual(pending.deposits.map((d) => d.id), [second.id, first.id]);
  assert.deepEqual((await admin('admin/deposits?q=722222222222')).deposits.map((d) => d.id), [second.id]);
  assert.deepEqual((await admin('admin/deposits?q=Baridi')).deposits.map((d) => d.id), [first.id]);
  await admin(`admin/deposits/${first.id}`, { approve: true });
  await admin(`admin/deposits/${second.id}`, { approve: true });
  assert.deepEqual((await admin('admin/deposits?status=pending')).deposits, []);
  assert.deepEqual((await admin('admin/deposits?status=approved')).deposits.map((d) => d.id), [second.id, first.id]);
  assert.deepEqual((await admin('admin/deposits?sort=oldest')).deposits.map((d) => d.id), [first.id, second.id]);
  assert.equal((await admin('admin/deposits?q=nobody')).deposits.length, 0);
});

test('pending requests are capped per player', async (t) => {
  const { user } = await serve(t);
  for (let i = 0; i < 5; i++) {
    assert.equal((await user('deposits', request({ txid: String(300000000000 + i) }))).status, 200);
  }
  assert.equal((await user('deposits', request({ txid: '400000000000' }))).status, 400);
});

test('USD deposits convert to DZD, the first deposit gets a 100% bonus, and later ones do not', async (t) => {
  const { user, admin } = await serve(t);
  const first = await user('deposits', request({ txid: '811111111111' }));
  const approved = await admin(`admin/deposits/${first.id}`, { approve: true });
  assert.equal(approved.points, 100000);
  assert.equal(approved.bonus, 100000);
  const second = await user('deposits', request({ txid: '822222222222', method: 'RedotPay', amount: 10 }));
  const next = await admin(`admin/deposits/${second.id}`, { approve: true });
  assert.equal(depositCredit(10 * 100, 'USD'), 200000); // 10 USD = 2,000 DZD
  assert.equal(next.points, 200000);
  assert.equal(next.bonus, 0);
  const me = (await user('me')).user;
  assert.equal(me.balance, 300000); // 3,000 DZD
  assert.equal(me.bonusBalance, 100000); // 1,000 DZD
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
