import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { config } from '../src/config.js';

async function serve(t) {
  const s = await setup();
  await new Promise((r) => s.app.server.listen(0, r));
  t.after(() => { s.app.closeStreams(); s.app.server.close(); s.app.server.closeAllConnections(); });
  const base = `http://localhost:${s.app.server.address().port}`;
  const post = (path, body, headers = {}) => fetch(`${base}/api/${path}`, {
    method: 'POST', headers: { 'X-Requested-With': 'hadafbet', ...headers }, body: JSON.stringify(body),
  });
  return { ...s, base, post };
}
const account = {
  username: 'taher19', email: 't@test.dz', password: 'password123', confirmPassword: 'password123',
  firstName: 'Taher', lastName: 'Ben', phone: '0550000000', city: 'Annaba', adult: true,
};

test('register, session, logout, login', async (t) => {
  const { base, post } = await serve(t);
  const made = await post('register', account);
  assert.equal(made.status, 200);
  assert.match(made.headers.get('set-cookie'), /HttpOnly/);
  const cookie = made.headers.get('set-cookie').split(';')[0];
  const me = await (await fetch(`${base}/api/me`, { headers: { cookie } })).json();
  assert.equal(me.user.username, 'taher19');
  assert.equal('password' in me.user, false);
  await post('logout', {}, { cookie });
  assert.equal((await fetch(`${base}/api/me`, { headers: { cookie } })).status, 401);
  assert.equal((await post('login', { identity: 'T@test.dz', password: 'password123' })).status, 200);
  assert.equal((await post('login', { identity: 'taher19', password: 'wrong' })).status, 401);
  assert.equal((await post('login', { identity: 'nobody', password: 'wrong' })).status, 401);
});

test('validates signup and names the field', async (t) => {
  const { post } = await serve(t);
  await post('register', account);
  const field = async (over) => (await (await post('register', { ...account, username: 'other', email: 'o@test.dz', ...over })).json()).field;
  assert.equal(await field({ username: 'TAHER19' }), 'username');
  assert.equal(await field({ email: 'T@TEST.dz' }), 'email');
  assert.equal(await field({ password: 'short' }), 'password');
  assert.equal(await field({ confirmPassword: 'different1' }), 'confirmPassword');
  assert.equal(await field({ firstName: '' }), 'firstName');
  assert.equal(await field({ phone: '123' }), 'phone');
  assert.equal(await field({ adult: false }), 'adult');
  assert.equal(await field({ referralCode: 'ZZZZ99' }), 'referralCode');
});

test('blocks cross-site posts, anonymous access and path traversal', async (t) => {
  const { base, post } = await serve(t);
  assert.equal((await post('login', {}, { 'X-Requested-With': '' })).status, 403);
  for (const path of ['bets', 'wallet', 'referrals', 'me']) assert.equal((await fetch(`${base}/api/${path}`)).status, 401);
  for (const path of ['/..%2fpackage.json', '/..%2f..%2fsrc%2fapp.js', '/%zz']) {
    const response = await fetch(base + path);
    assert.ok([400, 404].includes(response.status), `${path} ${response.status}`);
  }
});

test('login attempts are limited', async (t) => {
  const { post } = await serve(t);
  let status;
  for (let i = 0; i < 9; i++) status = (await post('login', { identity: 'x', password: 'y' })).status;
  assert.equal(status, 429);
});

test('invite link counts the visit and forwards the code', async (t) => {
  const { base, post, app, db } = await serve(t);
  await post('register', account);
  const { id, referral_code: code } = await db.get('SELECT id, referral_code FROM users');
  const response = await fetch(`${base}/r/${code}`, { redirect: 'manual' });
  assert.equal(response.headers.get('location'), `/register.html?ref=${code}`);
  assert.equal((await app.referrals.dashboard(id)).clicks, 1);
});

test('an allowed site gets a token and a one-use stream ticket; others get neither', async (t) => {
  const origin = 'https://site.github.io';
  config.allowedOrigins = [origin];
  t.after(() => { config.allowedOrigins = []; });
  const { base, post } = await serve(t);
  const preflight = (from) => fetch(`${base}/api/login`, { method: 'OPTIONS', headers: { Origin: from } });
  assert.equal((await preflight(origin)).headers.get('access-control-allow-origin'), origin);
  assert.equal((await preflight('https://evil.example')).headers.get('access-control-allow-origin'), null);

  assert.equal('token' in (await (await post('register', account)).json()), false);
  const { token } = await (await post('login', { identity: 'taher19', password: 'password123' }, { Origin: origin })).json();
  const headers = { Authorization: `Bearer ${token}` };
  assert.equal((await fetch(`${base}/api/me`, { headers })).status, 200);
  assert.equal((await post('stream-ticket', {})).status, 401);
  const { ticket } = await (await post('stream-ticket', {}, headers)).json();
  const stream = await fetch(`${base}/api/stream?ticket=${ticket}`, { headers: { Origin: origin } });
  assert.equal(stream.headers.get('access-control-allow-origin'), origin);
  await stream.body.cancel();
  await post('logout', {}, headers);
  assert.equal((await fetch(`${base}/api/me`, { headers })).status, 401);
});

test('every page is its own file and its links and assets exist', async (t) => {
  const { base } = await serve(t);
  for (const name of ['index', 'deposit', 'live', 'upcoming', 'results', 'sport', 'match', 'games', 'rocket', 'dice', 'penalty', 'chicken-road', 'login', 'register', 'bets', 'wallet', 'referrals', 'forgot', 'reset', 'verify', 'account', 'admin', 'admin-deposits', 'admin-withdrawals', 'admin-content', 'admin-messages', 'admin-support', 'admin-promos', 'menu', 'menu-sports', 'menu-games', 'menu-other', 'favorites', 'favorites-leagues', 'favorites-viewed', 'settings', 'messages', 'support', 'promo', 'info', 'daily', 'bet', 'leagues']) {
    const response = await fetch(`${base}/${name}.html`);
    assert.equal(response.status, 200, name);
    const page = await response.text();
    assert.match(page, new RegExp(`js/pages/${name}\\.js`));
    for (const [, path] of page.matchAll(/(?:href|src)="([^"#]+)"/g)) assert.equal((await fetch(`${base}/${path}`)).status, 200, `${name}: ${path}`);
  }
  // The home page is index.html; the old home address forwards to it.
  const root = await fetch(`${base}/`);
  assert.match(await root.text(), /js\/pages\/index\.js/);
  const legacy = await fetch(`${base}/home.html`);
  assert.equal(legacy.status, 200);
  assert.match(await legacy.text(), /url=index\.html/);
  const missing = await fetch(`${base}/no/such/page`);
  assert.equal(missing.status, 404);
  assert.match(await missing.text(), /<base href="\/">/);
});

test('health reports the server and the database', async (t) => {
  const { base } = await serve(t);
  const body = await (await fetch(`${base}/api/health`)).json();
  assert.equal(body.ok, true);
  assert.equal(body.db, true);
  assert.ok(body.now > 0);
});

test('the crash game is readable by all, playable when signed in, and its code is served', async (t) => {
  const { base, post } = await serve(t);
  assert.equal((await (await fetch(`${base}/api/crash`)).json()).phase, 'idle');
  assert.equal((await post('crash/bet', { slot: 0, stake: 100 })).status, 401);
  for (const path of ['js/shared/crash.js', 'js/errors.js']) assert.equal((await fetch(`${base}/${path}`)).status, 200);
  assert.equal((await fetch(`${base}/js/shared/..%2f..%2fapp.js`)).status, 404);
});
