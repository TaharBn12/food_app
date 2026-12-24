import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { createCatalog } from '../src/shared/catalog.js';
import { createEspn, decimal, espnDay, parseBoard, parseEvent } from '../src/shared/espn.js';
import { createOddsApi, mergeFeed, normalizeOdds } from '../src/providers/the-odds-api.js';

const quiet = { warn() {}, error() {} };

/** Same shape as a real ESPN event, reduced to the fields we read. */
const espnEvent = ({ id = '1', date = Date.now() + 3_600_000, state = 'pre', name = 'STATUS_SCHEDULED', completed = false, score = ['0', '0'], period, clock = "0'", odds = true, details = [], timeValid = true } = {}) => ({
  id, date: new Date(date).toISOString(),
  competitions: [{
    timeValid, altGameNote: 'English Premier League', details, status: { displayClock: clock, period, type: { name, state, completed } },
    competitors: ['home', 'away'].map((homeAway, i) => ({ homeAway, score: score[i], team: { id: homeAway, displayName: homeAway, logo: `https://a.espncdn.com/${homeAway}.png` } })),
    odds: odds ? [{
      moneyline: { home: { open: { odds: '+125' }, close: { odds: '+120' } }, away: { close: { odds: '+225' } }, draw: { close: { odds: '+250' } } },
      total: { over: { close: { line: 'o2.5', odds: '-115' } }, under: { close: { line: 'u2.5', odds: '-110' } } },
      pointSpread: { home: { close: { line: '-0.5', odds: '+110' } }, away: { close: { line: '+0.5', odds: '-150' } } },
    }] : [null],
  }],
});

test('ESPN: American odds, badges and markets', () => {
  assert.deepEqual([decimal('+120'), decimal('-150'), decimal('EVEN'), decimal('OFF'), decimal(undefined)], [2.2, 1.67, 2, null, null]);
  const m = parseEvent(espnEvent(), 'football');
  assert.deepEqual(m.markets, { h2h: { home: 2.2, away: 3.25, draw: 3.5 }, totals: { line: 2.5, over: 1.87, under: 1.91 }, spread: { line: -0.5, home: 2.1, away: 1.67 } });
  assert.deepEqual([m.id, m.status, m.league, m.homeLogo], ['espn-1', 'upcoming', 'English Premier League', 'https://a.espncdn.com/home.png']);
  const quarter = espnEvent();
  quarter.competitions[0].odds[0].total.over.close.line = 'o2.25';
  assert.equal(parseEvent(quarter, 'football').markets.totals, undefined);
  assert.equal(espnDay(Date.parse('2026-12-27T03:00:00Z')), '20261226');
});

test('ESPN: live, finished, postponed and extra time', () => {
  const read = (over) => parseEvent(espnEvent(over), 'football');
  const live = read({ state: 'in', name: 'STATUS_SECOND_HALF', period: 2, clock: "67'", score: ['2', '1'] });
  assert.deepEqual([live.status, live.minute, live.homeScore, live.detail, live.oddsAt], ['live', 67, 2, 'الشوط الثاني', 0]);
  const done = read({ state: 'post', name: 'STATUS_FULL_TIME', completed: true, score: ['2', '1'] });
  assert.deepEqual([done.status, done.homeScore, done.markets], ['finished', 2, {}]);
  assert.equal(read({ state: 'post', name: 'STATUS_POSTPONED' }).status, 'cancelled');
  const goal = (team, value) => ({ scoringPlay: true, clock: { value }, team: { id: team } });
  const extra = { state: 'post', name: 'STATUS_FINAL_AET', completed: true, score: ['2', '1'] };
  const settled = read({ ...extra, details: [goal('home', 900), goal('away', 5400), goal('home', 6600)] });
  assert.deepEqual([settled.status, settled.homeScore, settled.awayScore], ['finished', 1, 1]);
  assert.equal(read(extra).status, 'finished'); // no goals listed before 90: 0-0
  assert.equal(read({ ...extra, details: [goal('home', 900)] }).status, 'cancelled'); // does not add up: refund
});

test('ESPN: a bet goes from real price to payout, and betting closes at kick-off', async () => {
  const t = await setup();
  const user = await t.addUser();
  let events = [espnEvent(), espnEvent({ id: '2', odds: false })];
  const urls = [];
  const espn = createEspn({ store: t.app.matches, daysAhead: 0, log: quiet, fetchImpl: async (url) => {
    urls.push(url);
    if (url.includes('basketball')) return new Response('', { status: 503 });
    return Response.json({ events: url.includes('/soccer/') ? events : [] });
  } });
  await espn.poll();
  // the one without a published price gets ours
  assert.deepEqual(t.app.matches.list().map((m) => [m.id, m.computed]).sort(), [['espn-1', false], ['espn-2', true]]);
  await t.bet(user, 100, [t.pick('espn-1', 'home', 2.2)]);
  events = [espnEvent({ date: Date.now() - 60_000, state: 'in', period: 1, clock: "1'" })];
  await t.app.matches.upsert('espn', [parseEvent(events[0], 'football')]);
  await assert.rejects(() => t.bet(user, 100, [t.pick('espn-1', 'home', 2.2)]), /مغلق/);
  events = [espnEvent({ date: Date.now() - 7_200_000, state: 'post', name: 'STATUS_FULL_TIME', completed: true, score: ['1', '0'] })];
  urls.length = 0;
  await espn.poll();
  assert.ok(urls.length <= 2 && urls.every((u) => u.includes('soccer'))); // only the day in play
  assert.equal(await t.balance(user), 9900 + 220);
});

test('ESPN: points come back when a match never gets a result', async () => {
  const t = await setup();
  const user = await t.addUser();
  await t.app.matches.upsert('espn', [parseEvent(espnEvent(), 'football')]);
  await t.bet(user, 100, [t.pick('espn-1', 'home', 2.2)]);
  await createEspn({ store: t.app.matches, daysAhead: 0, log: quiet, fetchImpl: async () => Response.json({ events: [] }) }).poll(Date.now() + 4 * 86_400_000);
  assert.equal(await t.balance(user), 10_000);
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
  const t = await setup();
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
  const t = await setup();
  const user = await t.addUser();
  await t.put(t.match('m1'));
  await t.bet(user, 100, [t.pick('m1', 'home', 2)]);
  await t.app.matches.retireOthers('the-odds-api');
  assert.equal(await t.balance(user), 10_000);
});

test('ESPN: tennis sets, fights, other sports and computed prices', () => {
  const soon = new Date(Date.now() + 3_600_000).toISOString();
  const day = espnDay(Date.parse(soon));
  const player = (homeAway, name, rank) => ({ homeAway, athlete: { displayName: name }, curatedRank: { current: rank }, linescores: [] });
  const game = (state, competitors, over = {}) => ({ id: '77', date: soon, status: { type: { state, completed: state === 'post', name: 'STATUS_FINAL', ...over } }, competitors });
  const tour = (g) => parseBoard({ leagues: [{ abbreviation: 'ATP' }], events: [{ id: '865-2026', name: 'Open', groupings: [{ competitions: [g] }] }] }, ['tennis', 'tennis/atp'], day)[0];
  const next = tour(game('pre', [player('home', 'A', 2), player('away', 'B', 90)]));
  assert.deepEqual([next.id, next.league, next.meta.computed], ['espn-tennis-77', 'ATP · Open', true]);
  assert.ok(next.markets.h2h.home < next.markets.h2h.away && !next.markets.h2h.draw);
  const sets = (homeAway, won) => ({ ...player(homeAway, homeAway, 1), linescores: won.map((winner) => ({ winner })) });
  const done = tour(game('post', [sets('home', [true, false, true]), sets('away', [false, true, false])]));
  assert.deepEqual([done.status, done.homeScore, done.awayScore], ['finished', 2, 1]);
  assert.equal(tour(game('post', [sets('home', [true]), sets('away', [false])], { name: 'STATUS_RETIRED' })).status, 'cancelled');

  const fighter = (order, winner) => ({ order, winner, athlete: { displayName: `F${order}` }, records: [{ summary: '16-10-0' }] });
  const [fight] = parseBoard({ leagues: [{ name: 'UFC' }], events: [{ id: '9', competitions: [game('post', [fighter(2, true), fighter(1, false)])] }] }, ['mma', 'mma/ufc'], day);
  assert.deepEqual([fight.id, fight.home, fight.homeScore, fight.awayScore], ['espn-mma-77', 'F1', 0, 1]);

  const club = (homeAway, summary) => ({ homeAway, score: '0', team: { id: homeAway, displayName: homeAway }, records: [{ summary }] });
  const [ice] = parseBoard({ leagues: [{ name: 'National Hockey League' }], events: [{ id: '5', competitions: [game('pre', [club('home', '20-5-3'), club('away', '6-22-2')])] }] }, ['hockey', 'hockey/nhl'], day);
  assert.deepEqual([ice.id, ice.sport, ice.league, ice.meta.path], ['espn-hockey-5', 'hockey', 'National Hockey League', 'hockey/nhl']);
  assert.ok(ice.markets.h2h.home > 1 && ice.markets.h2h.home < ice.markets.h2h.away);
});

test('ESPN: big competitions show beyond the next days, under the same ids', async () => {
  const later = new Date(Date.now() + 12 * 86_400_000).toISOString();
  const club = (homeAway) => ({ homeAway, score: '0', team: { id: homeAway, displayName: homeAway } });
  const event = { id: '50', date: later, season: { slug: '2026-27-laliga' }, competitions: [{ date: later, status: { type: { state: 'pre' } }, competitors: [club('home'), club('away')] }] };
  const saved = [];
  const asked = [];
  const feed = createEspn({
    store: { active: () => [], upsert: (_, list) => saved.push(...list) },
    fetchImpl: async (url) => {
      asked.push(url);
      return Response.json(/esp\.1\/.*dates=\d{6}&/.test(url) ? { leagues: [{ name: 'Spanish LALIGA' }], events: [event] } : { events: [] });
    },
  });
  await feed.poll();
  assert.ok(asked.some((u) => u.includes('soccer/eng.1/')));
  assert.deepEqual([...new Set(saved.map((m) => `${m.id} ${m.league} ${m.meta.path}`))], ['espn-50 Spanish LALIGA soccer/all']);
});

test('ESPN: every listed competition, and its coming matches on demand', async () => {
  const later = new Date(Date.now() + 90 * 86_400_000).toISOString();
  const club = (homeAway) => ({ homeAway, score: '0', team: { id: homeAway, displayName: homeAway } });
  const game = (id, state) => ({ id, date: later, competitions: [{ date: later, status: { type: { state, completed: state === 'post' } }, competitors: [club('home'), club('away')] }] });
  const saved = [];
  const catalog = createCatalog({
    store: { upsert: (_, list) => saved.push(...list) },
    fetchImpl: async (url) => Response.json(url.includes('dropdown') ? { leagues: [{ slug: 'ger.2', name: 'German 2. Bundesliga' }, { slug: 'ger.3', name: 'Empty' }] }
      : url.includes('ger.2') ? { leagues: [{ name: 'German 2. Bundesliga' }], events: [game('7', 'pre'), game('8', 'post')] } : { events: [] }),
  });
  assert.equal((await catalog.leagues('football')).length, 2);
  assert.deepEqual((await catalog.matches('football', 'ger.2')).ids, ['espn-7']);
  assert.deepEqual([saved[0].league, saved[0].meta.slug], ['German 2. Bundesliga', 'ger.2']);
  assert.deepEqual((await catalog.matches('football', 'ger.3')).ids, []);
  await assert.rejects(catalog.matches('football', '../x'), /البطولة غير موجودة/);
});

test('ESPN: other sports are read month by month, up to the next one with matches', async () => {
  const later = new Date(Date.now() + 100 * 86_400_000).toISOString();
  const player = (homeAway) => ({ homeAway, athlete: { displayName: homeAway } });
  const asked = [];
  const saved = [];
  const catalog = createCatalog({
    store: { upsert: (_, list) => saved.push(...list) },
    fetchImpl: async (url) => {
      if (url.includes('dropdown')) return Response.json({ leagues: [{ slug: 'atp', name: 'ATP' }] });
      asked.push(url);
      const events = asked.length === 4 ? [{ id: '1', name: 'Open', groupings: [{ competitions: [{ id: '9', date: later, status: { type: { state: 'pre' } }, competitors: [player('home'), player('away')] }] }] }] : [];
      return Response.json({ leagues: [{ abbreviation: 'ATP' }], events });
    },
  });
  assert.deepEqual((await catalog.matches('tennis', 'atp')).ids, ['espn-tennis-9']);
  assert.equal(asked.length, 4);
  assert.match(asked[0], /tennis\/atp\/scoreboard\?dates=\d{6}&/);
  assert.deepEqual([saved[0].meta.path, saved[0].meta.slug], ['tennis/atp', 'atp']);
  await assert.rejects(catalog.leagues('golf'), /الرياضة غير موجودة/);
});
