import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { config } from '../src/config.js';

async function serve(t) {
  const s = await setup();
  await new Promise((r) => s.app.server.listen(0, r));
  t.after(() => { s.app.closeStreams(); s.app.server.close(); s.app.server.closeAllConnections(); });
  const base = `http://localhost:${s.app.server.address().port}/api`;
  const member = async (username) => {
    const made = await fetch(`${base}/register`, {
      method: 'POST', headers: { 'X-Requested-With': 'hadafbet' },
      body: JSON.stringify({ username, email: `${username}@test.dz`, password: 'password123', confirmPassword: 'password123', firstName: 'Test', lastName: 'User', phone: '0550000000', city: 'Algiers', adult: true }),
    });
    const cookie = made.headers.get('set-cookie').split(';')[0];
    return async (path, body) => {
      const response = await fetch(`${base}/${path}`, {
        method: body ? 'POST' : 'GET', headers: { 'X-Requested-With': 'hadafbet', cookie }, body: body && JSON.stringify(body),
      });
      return { status: response.status, ...(await response.json()) };
    };
  };
  const user = await member('player1');
  const admin = await member('boss1');
  const { id } = await s.db.get("SELECT id FROM users WHERE username = 'player1'");
  await s.app.wallet.move(id, 10_000 * 100, 'test');
  config.admins.push('boss1');
  t.after(() => config.admins.splice(config.admins.indexOf('boss1'), 1));
  return { ...s, user, admin };
}

test('only an admin manages content, and settings apply to betting', async (t) => {
  const { user, admin, put, match, pick } = await serve(t);
  assert.equal((await user('admin/content')).status, 403);
  assert.equal((await user('admin/site', { bettingOpen: false })).status, 403);
  await put(match('m1'));
  const bet = { stake: 100, selections: [pick('m1', 'home', 2)], mode: 'multi', requestId: 'request-site-1' };
  assert.equal((await admin('admin/site', { bettingOpen: false, announcement: 'x'.repeat(500) })).site.announcement.length, 200);
  assert.equal((await user('bets', bet)).status, 409);
  await admin('admin/site', { bettingOpen: true });
  assert.equal((await user('bets', bet)).status, 200);
});

test('messages are counted until read and only link to this site', async (t) => {
  const { user, admin } = await serve(t);
  assert.equal((await admin('admin/messages', { title: 'a', body: 'b', link: 'https://evil.example' })).status, 400);
  assert.equal((await admin('admin/messages', { title: 'a', body: 'b', link: 'promo.html' })).status, 200);
  assert.equal((await user('me')).user.unread, 1);
  await user('messages/read', {});
  assert.equal((await user('me')).user.unread, 0);
});

test('support questions reach the admin and the reply reaches the player', async (t) => {
  const { user, admin } = await serve(t);
  for (let i = 0; i < 3; i++) assert.equal((await user('support', { body: `question ${i}` })).status, 200);
  assert.equal((await user('support', { body: 'one too many' })).status, 400);
  const [ticket] = (await admin('admin/content')).tickets;
  await admin(`admin/tickets/${ticket.id}`, { reply: 'answer' });
  const answered = (await user('support')).tickets.find((x) => x.id === ticket.id);
  assert.equal(answered.reply, 'answer');
  assert.ok(answered.replied_at > 0);
  const { notices } = await user('messages');
  assert.equal(notices.length, 1);
  assert.match(notices[0].body, /answer/);
  assert.equal(notices[0].link, 'support.html');
  assert.equal((await user('me')).user.unread, 1);
  await user('messages/read', {});
  assert.equal((await user('me')).user.unread, 0);
  assert.equal((await admin('support')).tickets.length, 0);
});

test('a gift code pays once per player, up to its limit, while active', async (t) => {
  const { user, admin } = await serve(t);
  const code = { code: 'gift10', points: 10, maxUses: 2, days: 1 };
  assert.equal((await admin('admin/promos', { ...code, points: 5001 })).status, 400);
  assert.equal((await admin('admin/promos', code)).status, 200);
  assert.equal((await admin('admin/promos', code)).status, 409);
  const before = (await user('me')).user.balance;
  assert.equal((await user('promo', { code: ' Gift10 ' })).status, 200);
  assert.equal((await user('promo', { code: 'GIFT10' })).status, 400);
  assert.equal((await user('me')).user.balance, before + 1000);
  await admin('admin/promos/GIFT10', { active: false });
  assert.equal((await admin('promo', { code: 'GIFT10' })).status, 400);
});

test('profile, sign-in history and ending other sessions', async (t) => {
  const { user, app } = await serve(t);
  assert.equal((await user('profile', { firstName: 'Taher', lastName: 'B', city: 'Annaba' })).status, 200);
  assert.equal((await user('me')).user.city, 'Annaba');
  const other = await app.auth.login({ identity: 'player1', password: 'password123' }, '10.9.9.9');
  assert.ok((await user('logins')).logins.length >= 1);
  await user('sessions/end-others', {});
  assert.ok(!(await app.auth.userFor(other.token)));
  assert.equal((await user('me')).status, 200);
});
