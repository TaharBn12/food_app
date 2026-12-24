/**
 * Extra information for the match page from ESPN's match summary: earlier
 * meetings, recent form, stadium and statistics. The source sends hundreds of
 * kilobytes, so only the fields we show are kept. Shared by server and browser.
 */
const HOST = 'https://site.api.espn.com/apis/site/v2/sports';
const PATHS = { football: 'soccer/all', basketball: 'basketball/nba' };
const STATS = {
  football: ['possessionPct', 'totalShots', 'shotsOnTarget', 'wonCorners', 'foulsCommitted', 'yellowCards', 'redCards'],
  basketball: ['fieldGoalPct', 'threePointFieldGoalPct', 'totalRebounds', 'assists', 'steals', 'turnovers'],
};
const pathOf = (match) => match.meta?.path ?? PATHS[match.sport];
export const NO_DETAILS = { venue: null, meetings: [], recent: [], stats: [] };

const picture = (url) => (typeof url === 'string' && url.startsWith('https://a.espncdn.com/') ? url : null);
const score = (value) => { const n = Number.parseInt(value?.displayValue ?? value, 10); return Number.isFinite(n) ? n : null; };
const played = (game) => Number.isFinite(game.at) && game.homeScore !== null && game.awayScore !== null;
const newest = (a, b) => b.at - a.at;

function meeting(event) {
  const side = (name) => event.competitors?.find((c) => c.homeAway === name);
  const home = side('home'), away = side('away');
  if (event.status !== 'post' || !home?.team || !away?.team) return null;
  return {
    at: Date.parse(event.date), home: home.team.displayName, away: away.team.displayName,
    homeLogo: picture(home.team.logo), awayLogo: picture(away.team.logo), homeScore: score(home.score), awayScore: score(away.score),
  };
}

function recentGame(event, team) {
  const us = { name: team.displayName, logo: picture(team.logo) };
  const them = { name: event.opponent?.displayName, logo: picture(event.opponentLogo) };
  if (!them.name) return null;
  const [home, away] = event.homeTeamId === team.id ? [us, them] : [them, us];
  return {
    at: Date.parse(event.gameDate), home: home.name, away: away.name, homeLogo: home.logo, awayLogo: away.logo,
    homeScore: score(event.homeTeamScore), awayScore: score(event.awayTeamScore), result: ['W', 'D', 'L'].includes(event.gameResult) ? event.gameResult : null,
  };
}

export function parseDetails(summary, sport) {
  const game = summary.header?.competitions?.[0];
  const idOf = (name) => game?.competitors?.find((c) => c.homeAway === name)?.team?.id;
  const ids = [idOf('home'), idOf('away')];

  const place = summary.gameInfo?.venue;
  const venue = place?.fullName ? {
    name: place.fullName, city: place.address?.city ?? null, country: place.address?.country ?? place.address?.state ?? null, image: picture(place.images?.[0]?.href),
  } : null;

  const events = new Map((summary.seasonseries ?? []).flatMap((s) => s.events ?? []).map((e) => [e.id, e]));
  const meetings = [...events.values()].map(meeting).filter((g) => g && played(g)).sort(newest).slice(0, 15);

  const recent = (summary.lastFiveGames ?? []).filter((t) => t.team).sort((a, b) => ids.indexOf(a.team.id) - ids.indexOf(b.team.id))
    .map(({ team, events: games = [] }) => ({ team: team.displayName, games: games.map((e) => recentGame(e, team)).filter((g) => g && played(g)).sort(newest) }))
    .filter((t) => t.games.length);

  // Before kickoff the same fields hold season averages, which are not about this match.
  const stats = [];
  if (['in', 'post'].includes(game?.status?.type?.state)) {
    const of = (id) => summary.boxscore?.teams?.find((t) => t.team?.id === id)?.statistics ?? [];
    const [home, away] = ids.map(of);
    for (const name of STATS[sport] ?? []) {
      const [h, a] = [home, away].map((list) => Number.parseFloat(list.find((s) => s.name === name)?.displayValue));
      if (Number.isFinite(h) && Number.isFinite(a)) stats.push({ name, home: h, away: a });
    }
  }
  return { venue, meetings, recent, stats };
}

const MINUTE = 60_000;
const KEEP = { live: MINUTE, upcoming: 30 * MINUTE, finished: 360 * MINUTE };

/** Returns read(match): details from a small cache, or empty details when the source has none or fails. */
export function createDetails({ fetchImpl = (...a) => fetch(...a), max = 200, log = console } = {}) {
  const cache = new Map(); // id → { status, until, data }

  async function load(match) {
    const response = await fetchImpl(`${HOST}/${pathOf(match)}/summary?event=${match.id.split('-').at(-1)}`, { signal: AbortSignal.timeout(12_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return parseDetails(await response.json(), match.sport);
  }

  return async function read(match, now = Date.now()) {
    // Players have no match summary.
    if (!/^espn-(?:[a-z]+-)?\d+$/.test(match.id) || !pathOf(match) || match.sport === 'tennis' || match.sport === 'mma') return NO_DETAILS;
    const old = cache.get(match.id);
    if (old && old.until > now && old.status === match.status) return old.data;
    const entry = { status: match.status, until: now + (KEEP[match.status] ?? MINUTE) };
    // Visitors who arrive together share one request; a failure is tried again after a minute.
    entry.data = load(match).catch((error) => {
      log.error(`ESPN details ${match.id}: ${error.message}`);
      entry.until = Math.min(entry.until, now + MINUTE);
      return old?.data ?? NO_DETAILS;
    });
    cache.delete(match.id);
    cache.set(match.id, entry);
    if (cache.size > max) cache.delete(cache.keys().next().value);
    return entry.data;
  };
}
