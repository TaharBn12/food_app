import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { createMailer } from '../src/mail.js';
import { config } from '../src/config.js';

let shared;
async function freshDb() {
  shared ??= openDb('memory://');
  const db = await shared;
  await db.reset();
  return db;
}

async function serve(t, enabled = true) {
  const inbox = [];
  const db = await freshDb();
  const app = createApp(db, { mail: { enabled, lastError: null, send: async (m) => { inbox.push(m); return true; } } });
  await new Promise((r) => app.server.listen(0, r));
  t.after(() => { app.closeStreams(); app.server.close(); app.server.closeAllConnections(); });
  const call = async (path, body, cookie = '') => {
    const response = await fetch(`http://localhost:${app.server.address().port}/api/${path}`, body === undefined ? { headers: { cookie } } : {
      method: 'POST', headers: { 'X-Requested-With': 'hadafbet', cookie }, body: JSON.stringify(body),
    });
    return { status: response.status, cookie: response.headers.get('set-cookie')?.split(';')[0], ...(await response.json()) };
  };
  const join = (name, extra = {}) => call('register', {
    username: name, email: `${name}@test.dz`, password: 'password123', confirmPassword: 'password123',
    firstName: 'Test', lastName: 'User', phone: '0550000000', city: 'Algiers', adult: true, ...extra,
  });
  const mailed = async (page, to) => {
    for (let i = 0; i < 100; i++) {
      const found = inbox.findLast((m) => m.path.startsWith(page) && (!to || m.to === to));
      if (found) return found.path.split('#')[1];
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error(`no ${page} mail`);
  };
  return { db, app, call, join, inbox, mailed };
}

test('a reset link works once, ends other sessions and confirms the email', async (t) => {
  const { call, join, mailed, db } = await serve(t);
  const old = await join('taher');
  assert.equal((await call('password/forgot', { email: 'TAHER@test.dz' })).status, 200);
  const token = await mailed('reset.html');
  assert.equal((await db.get("SELECT COUNT(*) AS n FROM email_tokens WHERE token_hash = $1", token)).n, 0); // only its hash is stored
  assert.equal((await call('password/reset', { token, password: 'short' })).field, 'password');
  assert.equal((await call('email/confirm', { token })).status, 400); // wrong kind
  const [a, b] = await Promise.all([call('password/reset', { token, password: 'new-password' }), call('password/reset', { token, password: 'other-password' })]);
  assert.deepEqual([a.status, b.status].sort(), [200, 400]);
  const done = a.status === 200 ? a : b;
  assert.equal(done.user.verified, true);
  assert.equal((await call('me', undefined, done.cookie)).status, 200);
  assert.equal((await call('me', undefined, old.cookie)).status, 401);
  assert.equal((await call('login', { identity: 'taher', password: 'password123' })).status, 401);
});

test('recovery does not reveal unknown addresses, and expired links fail', async (t) => {
  const { call, join, mailed, inbox, db } = await serve(t);
  await join('taher');
  assert.deepEqual(await call('password/forgot', { email: 'nobody@test.dz' }), { status: 200, cookie: undefined, ok: true });
  await call('password/forgot', { email: 'taher@test.dz' });
  const token = await mailed('reset.html');
  assert.equal(inbox.some((m) => m.to === 'nobody@test.dz'), false);
  await db.run('UPDATE email_tokens SET expires_at = 1');
  assert.equal((await call('password/reset', { token, password: 'new-password' })).status, 400);
  assert.equal((await call('password/reset', { password: 'new-password' })).status, 400);
});

test('without mail settings recovery says so and referrals still qualify', async (t) => {
  const { call, join, app, db } = await serve(t, false);
  const { user } = await join('host');
  assert.equal((await call('password/forgot', { email: 'host@test.dz' })).status, 503);
  const friend = await join('friend', { referralCode: user.referralCode });
  await app.referrals.onWager(friend.user.id, 100_000, 'bet', 1);
  assert.equal((await db.get('SELECT referral_status AS s FROM users WHERE id = $1', friend.user.id)).s, 'qualified');
});

test('with mail, a friend counts only after confirming, and claiming needs a confirmed email', async (t) => {
  const { call, join, app, db, mailed } = await serve(t);
  const host = await join('host');
  const friend = await join('friend', { referralCode: host.user.referralCode });
  await app.referrals.onWager(friend.user.id, 100_000, 'bet', 1);
  const status = async () => (await db.get('SELECT referral_status AS s FROM users WHERE id = $1', friend.user.id)).s;
  assert.equal(await status(), 'pending');
  const token = await mailed('verify.html', 'friend@test.dz');
  assert.equal((await call('email/confirm', { token })).status, 200);
  assert.equal((await call('email/confirm', { token })).status, 200); // opened twice
  assert.equal(await status(), 'qualified');
  const signup = await db.get("SELECT COUNT(*) AS n FROM commissions WHERE user_id = $1 AND kind = 'signup'", host.user.id);
  assert.equal(signup.n, 1);
  assert.equal((await call('referrals/claim', {}, host.cookie)).status, 400);
  await call('email/confirm', { token: await mailed('verify.html', 'host@test.dz') });
  assert.equal((await call('referrals/claim', {}, host.cookie)).status, 200);
});

test('changing the password or email needs the current password', async (t) => {
  const { call, join, mailed } = await serve(t);
  const me = await join('taher');
  await join('other');
  const phone = await call('login', { identity: 'taher', password: 'password123' });
  assert.equal((await call('password/change', { current: 'wrong', password: 'new-password' }, me.cookie)).field, 'current');
  assert.equal((await call('password/change', { current: 'password123', password: 'new-password' }, me.cookie)).status, 200);
  assert.equal((await call('me', undefined, me.cookie)).status, 200);
  assert.equal((await call('me', undefined, phone.cookie)).status, 401);

  const first = await mailed('verify.html', 'taher@test.dz');
  assert.equal((await call('email/change', { email: 'new@test.dz', emailPassword: 'wrong' }, me.cookie)).field, 'emailPassword');
  assert.equal((await call('email/change', { email: 'OTHER@test.dz', emailPassword: 'new-password' }, me.cookie)).field, 'email');
  assert.equal((await call('email/change', { email: 'new@test.dz', emailPassword: 'new-password' }, me.cookie)).status, 200);
  assert.equal((await call('email/confirm', { token: first })).status, 400); // sent to the old address
  assert.equal((await call('email/confirm', { token: await mailed('verify.html', 'new@test.dz') })).status, 200);
});

test('the admin panel is for named admins: blocks accounts and reviews held referrals', async (t) => {
  t.after(() => { config.admins = []; });
  const { call, join, db } = await serve(t);
  const boss = await join('boss');
  for (const path of ['admin/overview', 'admin/users']) {
    assert.equal((await call(path)).status, 401);
    assert.equal((await call(path, undefined, boss.cookie)).status, 403);
  }
  assert.equal((await call('admin/users/1', { blocked: true }, boss.cookie)).status, 403);
  config.admins = ['boss', 'chief'];
  assert.equal((await join('Chief')).field, 'username'); // nobody can register an admin's name
  assert.equal((await call('me', undefined, boss.cookie)).user.admin, true);

  const friends = [];
  for (let i = 0; i < 5; i++) friends.push(await join(`friend${i}`, { referralCode: boss.user.referralCode }));
  const { held } = await call('admin/overview', undefined, boss.cookie);
  assert.deepEqual(held.map((u) => u.username), ['friend3', 'friend4']);
  assert.equal(held[0].sameIp, 5);
  assert.equal((await call(`admin/referrals/${held[0].id}`, { approve: true }, boss.cookie)).status, 200);
  assert.equal((await call(`admin/referrals/${held[0].id}`, { approve: true }, boss.cookie)).status, 409); // no second bonus
  assert.equal((await call(`admin/referrals/${held[1].id}`, { approve: false }, boss.cookie)).status, 200);
  const row = (id) => db.get('SELECT balance, referral_status AS status, referred_by AS by FROM users WHERE id = $1', id);
  assert.deepEqual(await row(held[0].id), { balance: 50_000, status: 'pending', by: boss.user.id });
  assert.deepEqual(await row(held[1].id), { balance: 0, status: 'none', by: null });

  const { users, more } = await call('admin/users?q=FRIEND1', undefined, boss.cookie);
  assert.deepEqual([users.length, more, 'password' in users[0]], [1, false, false]);
  assert.equal((await call(`admin/users/${users[0].id}`, { blocked: true }, boss.cookie)).status, 200);
  assert.equal((await call('me', undefined, friends[1].cookie)).status, 401);
  assert.equal((await call('login', { identity: 'friend1', password: 'password123' })).status, 403);
  await call(`admin/users/${users[0].id}`, { blocked: false }, boss.cookie);
  assert.equal((await call('login', { identity: 'friend1', password: 'password123' })).status, 200);
  assert.equal((await call(`admin/users/${boss.user.id}`, { blocked: true }, boss.cookie)).status, 400);
});

test('mail goes to Brevo, and a refusal is reported without the key', async (t) => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  let request;
  let answer = new Response('{}', { status: 201 });
  globalThis.fetch = async (url, options) => { request = { url, ...options, body: JSON.parse(options.body) }; return answer; };
  const mail = createMailer({ key: 'secret-key', from: 'me@test.dz', siteUrl: 'https://site.test/app' });
  const message = { to: 'a@test.dz', subject: 's', lines: ['x'], label: 'l', path: 'verify.html#T' };
  assert.equal(await mail.send(message), true);
  assert.equal(request.headers['api-key'], 'secret-key');
  assert.equal(request.body.sender.email, 'me@test.dz');
  assert.match(request.body.htmlContent, /href="https:\/\/site\.test\/app\/verify\.html#T"/);
  answer = new Response('{"message":"sender not valid"}', { status: 400 });
  t.mock.method(console, 'error', () => {});
  assert.equal(await mail.send(message), false);
  assert.equal(mail.lastError.message, 'Brevo 400: sender not valid');
  assert.equal(createMailer({ key: '', from: '', siteUrl: '' }).enabled, false);
});
