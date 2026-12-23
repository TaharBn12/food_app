/**
 * Real matches, scores, club badges and DraftKings prices from ESPN's public
 * scoreboards. They need no key and allow browsers, but ESPN does not document
 * or guarantee them. Shared by the server and the browser-only version.
 */
const HOST = 'https://site.api.espn.com/apis/site/v2/sports';
const FEEDS = [['football', 'soccer/all'], ['basketball', 'basketball/nba']];
const DAY = 86_400_000;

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

/** Turns one ESPN event into our match, or null if it cannot be shown. */
export function parseEvent(event, sport) {
  const game = event.competitions?.[0];
  const home = game?.competitors?.find((c) => c.homeAway === 'home');
  const away = game?.competitors?.find((c) => c.homeAway === 'away');
  const startsAt = Date.parse(event.date);
  if (!home?.team || !away?.team || !Number.isFinite(startsAt)) return null;
  const { type, period, displayClock } = game.status;
  const badge = (team) => (team.logo?.startsWith('https://a.espncdn.com/') ? team.logo : null);
  const match = {
    id: `espn-${event.id}`, sport, league: sport === 'basketball' ? 'NBA' : (game.altGameNote || event.season?.slug || 'Football'),
    home: home.team.displayName, away: away.team.displayName, homeLogo: badge(home.team), awayLogo: badge(away.team),
    startsAt, status: 'upcoming', homeScore: null, awayScore: null, minute: null, detail: null,
    markets: parseMarkets(game.odds?.[0], sport),
  };
  if (type.state === 'pre') return game.timeValid === false ? { ...match, markets: {} } : match;

  Object.assign(match, { homeScore: Number(home.score), awayScore: Number(away.score), oddsAt: 0 });
  if (type.state === 'in') {
    // Prices stay visible as information; oddsAt 0 keeps betting closed once the match has started.
    match.status = 'live';
    const half = type.name === 'STATUS_HALFTIME';
    match.detail = half ? 'استراحة' : PERIODS[sport][period] ?? 'وقت إضافي';
    if (sport === 'football') match.minute = Number.parseInt(displayClock, 10) || null;
    else if (!half && displayClock) match.detail += ` · ${displayClock}`;
    return match;
  }
  match.markets = {};
  match.status = type.completed ? 'finished' : 'cancelled';
  if (match.status === 'finished' && sport === 'football' && /AET|PEN|EXTRA/.test(type.name)) {
    // Football bets are decided after 90 minutes, when a match that went on was level.
    const goals = ninetyMinutes(game, home, away);
    if (goals === null) match.status = 'cancelled';
    else Object.assign(match, { homeScore: goals, awayScore: goals, detail: 'بعد 90 دقيقة' });
  }
  return match;
}

/**
 * store: { active(name), upsert(name, matches) }. Every fullEvery ms it reads yesterday
 * and the coming days, then calls onFull(time); matches in play are read every liveEvery ms.
 */
export function createEspn({ store, daysAhead = 5, fullEvery = 300_000, liveEvery = 20_000, lastFull = 0, onFull = () => {}, fetchImpl = (...a) => fetch(...a), log = console }) {
  let timer;
  let stopped = false;

  async function read(sport, path, day) {
    const response = await fetchImpl(`${HOST}/${path}/scoreboard?dates=${day}&limit=500`, { signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const known = new Set(store.active('espn').map((m) => m.id));
    return ((await response.json()).events ?? []).map((e) => parseEvent(e, sport)).filter(Boolean)
      .filter((m) => m.status !== 'upcoming' || m.markets.h2h || known.has(m.id));
  }

  async function poll(now = Date.now()) {
    const wanted = new Map(); // "path|day" → [sport, path, day]
    const want = (feed, at) => { const day = espnDay(at); wanted.set(`${feed[1]}|${day}`, [...feed, day]); };
    const full = now - lastFull >= fullEvery;
    if (full) for (const feed of FEEDS) for (const d of [...Array(daysAhead + 1).keys(), -1]) want(feed, now + d * DAY); // today first
    const waiting = store.active('espn').filter((m) => m.startsAt <= now);
    const gone = waiting.filter((m) => now - m.startsAt > 3 * DAY);
    for (const m of waiting) if (!gone.includes(m)) want(FEEDS.find(([sport]) => sport === m.sport), m.startsAt);

    let failures = 0;
    for (const [sport, path, day] of wanted.values()) {
      if (stopped) return;
      try {
        await store.upsert('espn', await read(sport, path, day));
      } catch (error) {
        failures++;
        log.error(`ESPN ${path} ${day}: ${error.message}`);
      }
    }
    if (full && failures < wanted.size) onFull((lastFull = now));
    // A match without a result after three days will not get one: give the points back.
    if (gone.length) await store.upsert('espn', gone.map((m) => ({ ...m, status: 'cancelled', markets: {} })));
  }

  async function loop() {
    try { await poll(); } catch (error) { log.error('ESPN poll failed:', error); }
    if (!stopped) timer = setTimeout(loop, liveEvery);
  }
  return { name: 'espn', start: loop, stop() { stopped = true; clearTimeout(timer); }, poll };
}
