import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { createApp } from '../src/app.js';
import { NO_DETAILS, createDetails, parseDetails } from '../src/shared/details.js';

const quiet = { error() {} };
const logo = 'https://a.espncdn.com/i/teamlogos/soccer/500/1.png';
const team = (id) => ({ id, displayName: `Team ${id}`, logo });
/** Same shape as ESPN's match summary, reduced to the fields we read. */
const summary = (state = 'pre') => ({
  header: { competitions: [{ status: { type: { state } }, competitors: [{ homeAway: 'home', team: { id: '1' } }, { homeAway: 'away', team: { id: '2' } }] }] },
  gameInfo: { venue: { fullName: 'Ground', address: { city: 'London', country: 'England' }, images: [{ href: 'https://elsewhere.example/a.jpg' }] } },
  seasonseries: [{ type: 'head-to-head', events: [
    { id: 'a', date: '2025-08-30T14:00:00Z', status: 'post', competitors: [{ homeAway: 'home', team: team('1'), score: '0' }, { homeAway: 'away', team: team('2'), score: '1' }] },
    { id: 'b', date: '2026-01-07T19:30:00Z', status: 'post', competitors: [{ homeAway: 'home', team: team('2'), score: '3' }, { homeAway: 'away', team: team('1'), score: '2' }] },
    { id: 'c', date: '2027-01-07T19:30:00Z', status: 'pre', competitors: [{ homeAway: 'home', team: team('2') }, { homeAway: 'away', team: team('1') }] },
  ] }],
  lastFiveGames: ['2', '1'].map((id) => ({ team: team(id), events: [
    { gameDate: '2026-12-13T14:00Z', homeTeamId: '9', awayTeamId: id, homeTeamScore: '4', awayTeamScore: '1', gameResult: 'L', opponent: { displayName: 'Other' }, opponentLogo: logo },
    { gameDate: '2026-12-19T14:00Z', homeTeamId: id, awayTeamId: '9', homeTeamScore: '1', awayTeamScore: '1', gameResult: 'D', opponent: { displayName: 'Other' }, opponentLogo: logo },
  ] })),
  boxscore: { teams: [{ team: { id: '2' }, statistics: [{ name: 'totalShots', displayValue: '4' }] }, { team: { id: '1' }, statistics: [{ name: 'totalShots', displayValue: '9' }, { name: 'possessionPct', displayValue: '60' }] }] },
});

test('match details: meetings, form, stadium and statistics', () => {
  const d = parseDetails(summary(), 'football');
  assert.deepEqual(d.venue, { name: 'Ground', city: 'London', country: 'England', image: null }); // pictures only from the allowed host
  assert.deepEqual(d.meetings.map((g) => [g.home, g.homeScore, g.awayScore]), [['Team 2', 3, 2], ['Team 1', 0, 1]]); // newest first, unplayed left out
  assert.deepEqual(d.recent.map((r) => r.team), ['Team 1', 'Team 2']); // home team first
  assert.deepEqual(d.recent[0].games.map((g) => [g.home, g.away, g.result]), [['Team 1', 'Other', 'D'], ['Other', 'Team 1', 'L']]);
  assert.deepEqual(d.stats, []); // season averages before kickoff are not this match
  assert.deepEqual(parseDetails(summary('in'), 'football').stats, [{ name: 'totalShots', home: 9, away: 4 }]);
  assert.deepEqual(parseDetails({}, 'football'), NO_DETAILS);
});

test('match details are cached, shared and survive a failing source', async () => {
  let calls = 0, fail = false;
  const read = createDetails({ log: quiet, fetchImpl: async (url) => {
    calls++;
    assert.match(url, /soccer\/all\/summary\?event=7$/);
    return fail ? new Response('', { status: 500 }) : Response.json(summary());
  } });
  const match = { id: 'espn-7', sport: 'football', status: 'upcoming' };
  const [a, b] = await Promise.all([read(match, 0), read(match, 0)]);
  assert.equal(a, b);
  assert.equal(calls, 1);
  fail = true;
  assert.equal(await read(match, 3_600_000), a); // the last good answer stays
  await read(match, 3_600_000 + 1000);
  assert.equal(calls, 2);
  await read(match, 3_600_000 + 61_000);
  assert.equal(calls, 3);
  assert.equal(await read({ ...match, id: 'other-7' }), NO_DETAILS);
  assert.equal(calls, 3);
});

test('GET /api/matches/:id/details', async (t) => {
  const { db, match } = await setup();
  const app = createApp(db, { details: async (m) => ({ ...NO_DETAILS, venue: { name: m.id } }) });
  await app.matches.upsert('espn', [match('espn-7')]);
  await new Promise((done) => app.server.listen(0, done));
  t.after(async () => { app.server.close(); await db.close(); });
  const url = `http://localhost:${app.server.address().port}/api/matches/`;
  assert.equal((await (await fetch(`${url}espn-7/details`)).json()).venue.name, 'espn-7');
  assert.equal((await fetch(`${url}espn-8/details`)).status, 404);
});
