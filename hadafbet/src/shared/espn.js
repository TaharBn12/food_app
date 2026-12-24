/**
 * Real matches, scores, club badges and DraftKings prices from ESPN's public
 * scoreboards. They need no key and allow browsers, but ESPN does not document
 * or guarantee them. Shared by the server and the browser-only version.
 */
import { computedPrices } from './pricing.js';

const HOST = 'https://site.api.espn.com/apis/site/v2/sports';
const DAY = 86_400_000;

/**
 * Every head-to-head scoreboard ESPN has: [our sport, path, query]. `soccer/all` holds all
 * football competitions; other sports are listed league by league. Golf and racing have no
 * two sides, and cricket is filed under series numbers that change, so they are left out.
 */
const feeds = (sport, base, names, query = '') => names.split(' ').map((name) => [sport, `${base}/${name}`, query]);
export const FEEDS = [
  ['football', 'soccer/all', ''],
  ...feeds('tennis', 'tennis', 'atp wta'),
  ...feeds('basketball', 'basketball', 'nba wnba nba-development nbl fiba mens-olympics-basketball womens-olympics-basketball'),
  ...feeds('basketball', 'basketball', 'mens-college-basketball womens-college-basketball', '&groups=50'),
  ...feeds('hockey', 'hockey', 'nhl pwhl mens-college-hockey womens-college-hockey hockey-world-cup olympics-mens-ice-hockey olympics-womens-ice-hockey'),
  ...feeds('volleyball', 'volleyball', 'mens-college-volleyball womens-college-volleyball'),
  ...feeds('baseball', 'baseball', 'mlb college-baseball college-softball caribbean-series dominican-winter-league mexican-winter-league puerto-rican-winter-league venezuelan-winter-league world-baseball-classic olympics-baseball'),
  ...feeds('american_football', 'football', 'nfl cfl ufl'),
  ...feeds('american_football', 'football', 'college-football', '&groups=80'),
  ...feeds('australian_football', 'australian-football', 'afl'),
  ...feeds('rugby', 'rugby', '268565 164205 180659 244293 271937 272073 267979 270557 270559 2009 17567 242041 289271 289272 289277 289279 270555 270563 236461 289274 282 283 289237 289262 289234'),
  ...feeds('rugby_league', 'rugby-league', '3'),
  ...feeds('mma', 'mma', 'ufc pfl'),
  ...feeds('lacrosse', 'lacrosse', 'pll nll mens-college-lacrosse womens-college-lacrosse'),
  ...feeds('field_hockey', 'field-hockey', 'womens-college-field-hockey'),
  ...feeds('water_polo', 'water-polo', 'mens-college-water-polo womens-college-water-polo'),
];
/**
 * The big football competitions are also read a month at a time, so their next matches
 * show during a break. `soccer/all` is only read a few days ahead.
 */
export const TOP_FEEDS = feeds('football', 'soccer', 'eng.1 esp.1 ita.1 ger.1 fra.1 uefa.champions uefa.europa uefa.europa.conf eng.fa eng.league_cup esp.copa_del_rey ita.coppa_italia ger.dfb_pokal fra.coupe_de_france ned.1 por.1 tur.1 ksa.1 col.1 conmebol.libertadores conmebol.sudamericana');
/** Matches saved before each one remembered its feed. */
const OLD_PATHS = { football: 'soccer/all', basketball: 'basketball/nba' };

const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });
/** ESPN files matches under their US Eastern date. */
export const espnDay = (at) => dayFormat.format(at).replaceAll('-', '');

/** "+120" → 2.2, "-150" → 1.67; anything else is not a price. */
export function decimal(american) {
  const n = String(american) === 'EVEN' ? 100 : Number(american);
  if (!Number.isFinite(n) || Math.abs(n) < 100) return null;
  return Math.round((1 + (n > 0 ? n / 100 : 100 / -n)) * 100) / 100;
}
const latest = (side) => side?.close ?? side?.open;
const priceOf = (side) => { const p = decimal(latest(side)?.odds); return p > 1 ? p : null; };
/** Quarter lines split a stake in two, which our rules do not cover. */
const lineOf = (side) => { const n = Number.parseFloat(String(latest(side)?.line ?? '').replace(/^[ou]/, '')); return Number.isInteger(n * 2) ? n : null; };

export function parseMarkets(odds, sport) {
  const markets = {};
  if (!odds) return markets;
  const money = odds.moneyline ?? {};
  const h2h = { home: priceOf(money.home), away: priceOf(money.away) };
  if (sport === 'football') h2h.draw = priceOf(money.draw) ?? decimal(odds.drawOdds?.moneyLine);
  if (h2h.home && h2h.away && (sport !== 'football' || h2h.draw)) markets.h2h = h2h;
  const total = { line: lineOf(odds.total?.over), over: priceOf(odds.total?.over), under: priceOf(odds.total?.under) };
  if (total.line && total.over && total.under && total.line === lineOf(odds.total.under)) markets.totals = total;
  const spread = { line: lineOf(odds.pointSpread?.home), home: priceOf(odds.pointSpread?.home), away: priceOf(odds.pointSpread?.away) };
  if (spread.line !== null && spread.home && spread.away && spread.line === -lineOf(odds.pointSpread.away)) markets.spread = spread;
  return markets;
}

/** Goals up to 90 minutes, or null if the list of goals does not explain a level score. */
function ninetyMinutes(game, home, away) {
  const goals = (game.details ?? []).filter((d) => d.scoringPlay && !d.shootout && d.clock?.value <= 5400);
  const count = (side) => goals.filter((d) => d.team?.id === side.team.id).length;
  return count(home) === count(away) ? count(home) : null;
}

const PERIODS = { football: { 1: 'الشوط الأول', 2: 'الشوط الثاني' }, basketball: { 1: 'الربع 1', 2: 'الربع 2', 3: 'الربع 3', 4: 'الربع 4' } };
const PERIOD_NAMES = { hockey: 'الفترة', american_football: 'الربع', australian_football: 'الربع', water_polo: 'الربع', lacrosse: 'الربع', field_hockey: 'الربع', tennis: 'المجموعة', mma: 'الجولة', baseball: 'الشوط', volleyball: 'الشوط', rugby: 'الشوط', rugby_league: 'الشوط' };

/** "2026-27-english-premier-league" → "English Premier League" */
const fromSlug = (slug) => slug?.replace(/^[\d-]+/, '').split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
const nameOf = (c) => c?.team?.displayName ?? c?.athlete?.displayName ?? c?.roster?.displayName;
/** Sets won in tennis, the winner alone in a fight, the score everywhere else. */
function scoreOf(c, sport) {
  if (sport === 'tennis') return (c.linescores ?? []).filter((set) => set.winner).length;
  if (sport === 'mma') return c.winner ? 1 : 0;
  return Number(c.score);
}

/**
 * Turns one ESPN game into our match, or null if it cannot be shown. A tournament or
 * a fight night holds many games, which are passed here one at a time as `game`.
 */
export function parseEvent(event, sport, { path = OLD_PATHS[sport], league, game = event.competitions?.[0], now = Date.now() } = {}) {
  const sides = game?.competitors ?? [];
  const side = (name, order) => sides.find((c) => (c.homeAway ? c.homeAway === name : c.order === order));
  const home = side('home', 1);
  const away = side('away', 2);
  const startsAt = Date.parse(game?.date ?? event.date);
  const names = [nameOf(home), nameOf(away)];
  if (!names[0] || !names[1] || names.includes('TBD') || !Number.isFinite(startsAt)) return null;
  const { type, period, displayClock } = game.status;
  const badge = (c) => {
    const url = c.team?.logo ?? c.athlete?.flag?.href;
    return url?.startsWith('https://a.espncdn.com/') ? url : null;
  };
  // Football and the NBA keep their short ids, so bets placed before still find them.
  const prefix = path === OLD_PATHS[sport] ? '' : `${sport.replaceAll('_', '')}-`;
  const match = {
    id: `espn-${prefix}${event.groupings || sport === 'mma' ? game.id : event.id}`, sport,
    league: league ?? (sport === 'basketball' ? 'NBA' : (game.altGameNote || fromSlug(event.season?.slug) || 'Football')),
    home: names[0], away: names[1], homeLogo: badge(home), awayLogo: badge(away),
    startsAt, status: 'upcoming', homeScore: null, awayScore: null, minute: null, detail: null,
    markets: parseMarkets(game.odds?.[0], sport), meta: { path },
  };
  if (type.state === 'pre') {
    if (game.timeValid === false) return { ...match, markets: {} };
    // Most competitions have no published price: ours come from the two records.
    if (!match.markets.h2h && startsAt > now) {
      match.markets.h2h = computedPrices(sport, home, away, game.neutralSite);
      match.meta.computed = true;
    }
    return match;
  }

  Object.assign(match, { homeScore: scoreOf(home, sport), awayScore: scoreOf(away, sport), oddsAt: 0 });
  if (type.state === 'in') {
    // Prices stay visible as information; oddsAt 0 keeps betting closed once the match has started.
    match.status = 'live';
    const half = type.name === 'STATUS_HALFTIME';
    match.detail = half ? 'استراحة' : PERIODS[sport]?.[period] ?? (PERIOD_NAMES[sport] && period ? `${PERIOD_NAMES[sport]} ${period}` : 'وقت إضافي');
    if (sport === 'football') match.minute = Number.parseInt(displayClock, 10) || null;
    else if (!half && displayClock && sport === 'basketball') match.detail += ` · ${displayClock}`;
    return match;
  }
  match.markets = {};
  match.status = type.completed ? 'finished' : 'cancelled';
  // A player who stops early gives no result to judge: the points go back.
  if (sport === 'tennis' && /RETIRE|WALKOVER|FORFEIT|DEFAULT/.test(type.name)) match.status = 'cancelled';
  if (match.status === 'finished' && sport === 'football' && /AET|PEN|EXTRA/.test(type.name)) {
    // Football bets are decided after 90 minutes, when a match that went on was level.
    const goals = ninetyMinutes(game, home, away);
    if (goals === null) match.status = 'cancelled';
    else Object.assign(match, { homeScore: goals, awayScore: goals, detail: 'بعد 90 دقيقة' });
  }
  return match;
}

/** This month and the next, as ESPN takes them: "202612", "202701". */
function months(now) {
  const day = espnDay(now);
  const year = Number(day.slice(0, 4)), month = Number(day.slice(4, 6));
  return [day.slice(0, 6), month === 12 ? `${year + 1}01` : `${year}${String(month + 1).padStart(2, '0')}`];
}

/** All the matches of one scoreboard answer for `day`. */
export function parseBoard(data, [sport, path], day) {
  const league = path === 'soccer/all' ? undefined : path === 'basketball/nba' ? 'NBA' : data.leagues?.[0]?.name;
  // One football competition read by itself gives the same matches as `soccer/all`, under the same ids.
  if (sport === 'football') path = 'soccer/all';
  return (data.events ?? []).flatMap((event) => {
    if (event.groupings) { // a tennis tournament: every draw, every round
      const name = `${data.leagues?.[0]?.abbreviation ?? ''} · ${event.name}`;
      return event.groupings.flatMap((g) => g.competitions ?? [])
        .filter((game) => !day || espnDay(Date.parse(game.date)) === day) // no day: all of them
        .map((game) => parseEvent(event, sport, { path, league: name, game }));
    }
    if (sport === 'mma') return (event.competitions ?? []).map((game) => parseEvent(event, sport, { path, league, game }));
    return parseEvent(event, sport, { path, league });
  }).filter(Boolean);
}

/**
 * store: { active(name), upsert(name, matches) }. Every fullEvery ms it reads yesterday
 * and the coming days, then calls onFull(time); matches in play are read every liveEvery ms.
 * A feed with nothing on (out of season, or unreachable) is left alone for quietFor ms.
 */
export function createEspn({ store, daysAhead = 5, fullEvery = 300_000, liveEvery = 20_000, quietFor = 3 * 3_600_000, lastFull = 0, onFull = () => {}, fetchImpl = (...a) => fetch(...a), log = console }) {
  let timer;
  let stopped = false;
  const quiet = new Map(); // path → time it is worth asking again

  async function read(feed, day) {
    const [, path, query] = feed;
    const response = await fetchImpl(`${HOST}/${path}/scoreboard?dates=${day}&limit=1000${query}`, { signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const found = parseBoard(await response.json(), feed, day);
    const known = new Set(store.active('espn').map((m) => m.id));
    // A month ("YYYYMM") only adds what lies beyond the days read one by one.
    if (day.length === 6) {
      const from = espnDay(Date.now() + daysAhead * DAY);
      return found.filter((m) => espnDay(m.startsAt) > from && (known.has(m.id) || (m.status === 'upcoming' && m.markets.h2h)));
    }
    return found.filter((m) => m.status !== 'upcoming' || m.markets.h2h || known.has(m.id));
  }

  async function poll(now = Date.now()) {
    const wanted = new Map(); // "path|day" → [feed, day]
    const want = (feed, at) => { const day = espnDay(at); wanted.set(`${feed[1]}|${day}`, [feed, day]); };
    const full = now - lastFull >= fullEvery;
    if (full) {
      // Today of every sport first, so the page fills quickly.
      for (const d of [0, ...[...Array(daysAhead).keys()].map((i) => i + 1), -1]) {
        for (const feed of FEEDS) if (!(quiet.get(feed[1]) > now)) want(feed, now + d * DAY);
        // The big competitions come right after today.
        if (d === 0) for (const feed of TOP_FEEDS) for (const month of months(now)) wanted.set(`${feed[1]}|${month}`, [feed, month]);
      }
    }
    const waiting = store.active('espn').filter((m) => m.startsAt <= now);
    const gone = waiting.filter((m) => now - m.startsAt > 3 * DAY);
    for (const m of waiting) {
      if (gone.includes(m)) continue;
      // A competition opened from the list may not be one of the feeds: its own path is read.
      const feed = FEEDS.find(([, path]) => path === (m.meta?.path ?? OLD_PATHS[m.sport])) ?? (m.meta?.path && [m.sport, m.meta.path, '']);
      if (feed) want(feed, m.startsAt);
    }

    let failures = 0;
    let saving = Promise.resolve(); // one write at a time
    const busy = new Set(); // feeds that had something, or were not fully read
    const queue = [...wanted.values()];
    const work = async () => {
      for (let job; !stopped && (job = queue.shift());) {
        const [feed, day] = job;
        try {
          const matches = await read(feed, day);
          if (!matches.length) continue;
          busy.add(feed[1]);
          await (saving = saving.catch(() => {}).then(() => store.upsert('espn', matches)));
        } catch (error) {
          failures++;
          log.error(`ESPN ${feed[1]} ${day}: ${error.message}`);
        }
      }
    };
    await Promise.all(Array.from({ length: 6 }, work));
    if (stopped) return;
    if (full && failures < wanted.size) {
      for (const [, path] of FEEDS) if (!busy.has(path) && !(quiet.get(path) > now)) quiet.set(path, now + quietFor);
      onFull((lastFull = now));
    }
    // A match without a result after three days will not get one: give the points back.
    if (gone.length) await store.upsert('espn', gone.map((m) => ({ ...m, status: 'cancelled', markets: {} })));
  }

  async function loop() {
    try { await poll(); } catch (error) { log.error('ESPN poll failed:', error); }
    if (!stopped) timer = setTimeout(loop, liveEvery);
  }
  return { name: 'espn', start: loop, stop() { stopped = true; clearTimeout(timer); }, poll };
}
