import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { createSimulator, drift, playMinute, priceMarkets } from '../src/providers/simulator.js';
import { createOddsApi, mergeFeed, normalizeOdds } from '../src/providers/the-odds-api.js';

// Fixed seed: the simulator is random, and a rare unlucky run must not block a deploy.
let seed = 19;
Math.random = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
};

const quiet = { warn() {}, error() {} };
const sum = (group) => Object.values(group).reduce((total, odds) => total + 1 / odds, 0);

test('simulator prices carry the margin and follow the score', () => {
  const start = priceMarkets('football', 1.4, 1.2, 0, 0, 0, 2.5);
  assert.ok(Math.abs(sum(start.h2h) - 1.06) < 0.02);
  const leading = priceMarkets('football', 1.4, 1.2, 60, 1, 0, 2.5);
  assert.ok(leading.h2h.home < start.h2h.home && leading.h2h.away > start.h2h.away);
  assert.equal(priceMarkets('football', 1.4, 1.2, 60, 2, 1, 2.5).totals.under, null); // already decided
  assert.ok(Math.abs(sum(priceMarkets('handball', 29, 27, 0, 0, 0, 56.5).h2h) - 1.06) < 0.02);
  assert.equal('draw' in priceMarkets('basketball', 112, 110, 0, 0, 0, 222.5).h2h, false);
});

test('pre-match prices keep moving but stay near the starting price', () => {
  const meta = { baseHome: 112, baseAway: 112, mood: 0, homeRate: 112, awayRate: 112 };
  const seen = new Set();
  for (let i = 0; i < 20_000; i++) {
    drift(meta, 0.0015);
    const { home } = priceMarkets('basketball', meta.homeRate, meta.awayRate, 0, 0, 0, 224.5).h2h;
    seen.add(home);
    assert.ok(home > 1.3 && home < 3.3, String(home));
  }
  assert.ok(seen.size > 10);
});

test('basketball never ends level', () => {
  for (let i = 0; i < 300; i++) {
    const m = { sport: 'basketball', status: 'live', minute: 0, homeScore: 0, awayScore: 0, meta: { homeRate: 112, awayRate: 112, line: 224.5, end: 48, pause: 0 } };
    while (m.status === 'live') playMinute(m);
    assert.notEqual(m.homeScore, m.awayScore);
  }
});

test('simulator fills the board and resumes after a restart', () => {
  const t = setup();
  const sim = createSimulator({ secondsPerMinute: 1000, store: t.app.matches });
  sim.start();
  sim.stop();
  const count = (status) => t.app.matches.list().filter((m) => m.status === status).length;
  assert.ok(count('live') >= 5 && count('upcoming') >= 15 && count('finished') >= 5);
  const id = t.app.matches.active('simulator').find((m) => m.status === 'live').id;
  const minute = t.app.matches.find(id).minute;
  const again = createSimulator({ secondsPerMinute: 1000, store: t.app.matches });
  again.start();
  again.stop();
  assert.ok(t.app.matches.find(id).status === 'finished' || t.app.matches.find(id).minute >= minute);
  for (let i = 0; i < 400; i++) again.tick(Date.now() + i * 4000);
  assert.ok(count('live') >= 1, 'the live board never runs dry');
});

const event = (over = {}) => ({
  id: 'e1', sport_key: 'soccer_epl', sport_title: 'EPL', commence_time: '2026-01-01T15:00:00Z', home_team: 'H', away_team: 'A',
  bookmakers: [2, 2.2, 2.1].map((price) => ({
    markets: [
      { key: 'h2h', last_update: '2026-01-01T14:00:00Z', outcomes: [{ name: 'A', price: 3.5 }, { name: 'H', price }, { name: 'Draw', price: 3.2 }] },
      { key: 'totals', last_update: '2026-01-01T14:01:00Z', outcomes: [{ name: 'Over', price: 1.9, point: 2.5 }, { name: 'Under', price: 1.95, point: 2.5 }] },
    ],
  })), ...over,
});
const before = Date.parse('2026-01-01T14:30:00Z');
const during = Date.parse('2026-01-01T16:00:00Z');
const score = (completed, h = '2', a = '1') => ({ ...event({ bookmakers: undefined }), completed, last_update: '2026-01-01T17:00:00Z', scores: [{ name: 'H', score: h }, { name: 'A', score: a }] });

test('real feed: median price per outcome', () => {
  const { markets, oddsAt } = normalizeOdds(event());
  assert.deepEqual(markets, { h2h: { home: 2.1, draw: 3.2, away: 3.5 }, totals: { line: 2.5, over: 1.9, under: 1.95 } });
  assert.equal(oddsAt, Date.parse('2026-01-01T14:01:00Z'));
});

test('real feed: upcoming, live, finished, abandoned', () => {
  const [upcoming] = mergeFeed({ odds: [event()], scores: [], known: [] }, before);
  assert.equal(upcoming.status, 'upcoming');
  const [live] = mergeFeed({ odds: [event()], scores: [score(false, '1', '0')], known: [upcoming] }, during);
  assert.deepEqual([live.status, live.homeScore, live.awayScore], ['live', 1, 0]);
  const [kept] = mergeFeed({ odds: null, scores: null, known: [live] }, during);
  assert.deepEqual([kept.homeScore, kept.markets], [1, live.markets]); // a failed request changes nothing
  const [dropped] = mergeFeed({ odds: [], scores: null, known: [live] }, during);
  assert.deepEqual([dropped.homeScore, dropped.markets], [1, {}]);
  const [done] = mergeFeed({ odds: [], scores: [score(true)], known: [live] }, during);
  assert.deepEqual([done.status, done.homeScore, done.awayScore], ['finished', 2, 1]);
  const [gone] = mergeFeed({ odds: [], scores: [], known: [live] }, during + 4 * 86_400_000);
  assert.equal(gone.status, 'cancelled');
});

test('real feed: polls, hides the key from the URL, survives a failing sport', async () => {
  const t = setup();
  const urls = [];
  const soon = new Date(Date.now() + 3_600_000).toISOString();
  const api = createOddsApi({
    key: 'secret', sports: ['broken', 'soccer_epl'], region: 'eu', pollSeconds: 600, store: t.app.matches, log: quiet,
    fetchImpl: async (url, { headers }) => {
      urls.push(url);
      assert.equal(headers['x-api-key'], 'secret');
      if (url.includes('broken')) return new Response('{}', { status: 500 });
      return Response.json(url.includes('/scores') ? [] : [event({ commence_time: soon })]);
    },
  });
  await api.poll();
  await api.poll();
  assert.equal(t.app.matches.list().length, 1);
  assert.equal(urls.some((u) => u.includes('secret')), false);
  assert.equal(urls.filter((u) => u.includes('soccer_epl/scores')).length, 1); // nothing has started yet
});

test('switching provider voids open bets on the old one', async () => {
  const t = setup();
  const user = await t.addUser();
  t.put(t.match('m1'));
  t.bet(user, 100, [t.pick('m1', 'home', 2)]);
  t.app.matches.retireOthers('the-odds-api');
  assert.equal(t.balance(user), 10_000);
});
