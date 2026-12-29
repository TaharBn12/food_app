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
    return async (path, body, method) => {
      const m = method || (body ? 'POST' : 'GET');
      const response = await fetch(`${base}/${path}`, {
        method: m, headers: { 'X-Requested-With': 'hadafbet', cookie }, body: body && JSON.stringify(body),
      });
      let json = {};
      try { json = await response.json(); } catch { /* no body */ }
      return { status: response.status, ...json };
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

test('chicken road admin config read/save round-trips', async (t) => {
  const { user, admin } = await serve(t);

  assert.equal((await user('admin/chicken-road')).status, 403);
  assert.equal((await user('admin/chicken-road/config', { rtp: 0.95 })).status, 403);

  const pub0 = await user('chicken-road/config');
  assert.equal(pub0.status, 200);
  assert.ok(pub0.config);

  const r0 = await admin('admin/chicken-road');
  assert.equal(r0.status, 200);
  assert.ok(r0.config);

  const saved = await admin('admin/chicken-road/config', { rtp: 0.95, lanes: 10, chanceMin: 8, chanceMax: 40, difficulties: { easy: 15 } });
  assert.equal(saved.status, 200);
  assert.equal(saved.config.rtp, 0.95);
  assert.equal(saved.config.lanes, 10);
  assert.equal(saved.config.chanceMin, 8);
  assert.equal(saved.config.chanceMax, 40);
  assert.equal(saved.config.difficulties.easy, 15);

  const pub1 = await user('chicken-road/config');
  assert.equal(pub1.config.rtp, 0.95);
  assert.equal(pub1.config.lanes, 10);

  const r1 = await admin('admin/chicken-road');
  assert.equal(r1.config.lanes, 10);
});

test('chicken road admin stats aggregate finished rounds', async (t) => {
  const { user, admin } = await serve(t);

  // Round 1: cross one lane, then cash out.
  assert.equal((await user('chicken-road/start', { stake: 10, difficulty: 'easy' })).status, 200);
  assert.equal((await user('chicken-road/step', {})).status, 200);
  const c1 = await user('chicken-road/cashout', {});
  assert.equal(c1.status, 200);

  // Round 2: step until the round ends (collision or full crossing).
  assert.equal((await user('chicken-road/start', { stake: 10, difficulty: 'medium' })).status, 200);
  for (let i = 0; i < 20; i++) {
    const r = await user('chicken-road/step', {});
    if (!r.round?.active) break;
  }
  // If still active, cash out to finish.
  const tail = await user('chicken-road/cashout', {});
  // cashout may 409 when already finished; both are acceptable.
  assert.ok(tail.status === 200 || tail.status === 409);

  const s = await admin('admin/chicken-road');
  assert.equal(s.status, 200);
  assert.equal(s.stats.rounds, 2);
  assert.ok(s.stats.wagered >= 2000);
  assert.ok(s.stats.paid >= 0);
  assert.equal(s.stats.house, s.stats.wagered - s.stats.paid);
  assert.ok(Number.isFinite(s.stats.houseEdge));
  assert.ok(Array.isArray(s.stats.byDifficulty));
  assert.ok(s.stats.byDifficulty.length >= 1);
  assert.ok(Array.isArray(s.stats.recent));
  assert.equal(s.stats.recent.length, 2);
  for (const r of s.stats.recent) {
    assert.ok(r.username);
    assert.ok(Number.isFinite(Number(r.stake)));
  }
});
