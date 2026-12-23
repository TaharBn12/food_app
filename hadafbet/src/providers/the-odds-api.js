/**
 * Real feed: https://the-odds-api.com/liveapi/guides/v4/
 * Prices are the median across the bookmakers of the chosen region.
 */
const HOST = 'https://api.the-odds-api.com/v4/sports';
const DAY = 86_400_000;

const median = (values) => {
  const sorted = values.toSorted((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
const toPrice = (values) => (values.length ? Math.round(median(values) * 100) / 100 : null);

const sportOf = (key) =>
  key.startsWith('soccer') ? 'football' : key.startsWith('basketball') ? 'basketball' : key.startsWith('handball') ? 'handball' : 'other';

/** Turns one /odds event into our markets plus the newest price time. */
export function normalizeOdds(event) {
  const h2h = { home: [], draw: [], away: [] };
  const lines = new Map();
  let oddsAt = 0;
  for (const book of event.bookmakers ?? []) {
    for (const market of book.markets ?? []) {
      if (market.key !== 'h2h' && market.key !== 'totals') continue;
      const updated = Date.parse(market.last_update ?? book.last_update);
      if (updated > oddsAt) oddsAt = updated;
      for (const outcome of market.outcomes) {
        if (!(outcome.price > 1)) continue;
        if (market.key === 'h2h') {
          const side = outcome.name === event.home_team ? 'home' : outcome.name === event.away_team ? 'away' : outcome.name === 'Draw' ? 'draw' : null;
          if (side) h2h[side].push(outcome.price);
        } else if (outcome.point !== undefined) {
          const line = lines.get(outcome.point) ?? { over: [], under: [] };
          line[outcome.name === 'Over' ? 'over' : 'under'].push(outcome.price);
          lines.set(outcome.point, line);
        }
      }
    }
  }
  const markets = {};
  if (h2h.home.length && h2h.away.length) {
    markets.h2h = { home: toPrice(h2h.home), away: toPrice(h2h.away) };
    // Football always has a draw; if nobody prices it, it is suspended, not absent.
    if (h2h.draw.length || event.sport_key.startsWith('soccer')) markets.h2h.draw = toPrice(h2h.draw);
  }
  // Use the line most bookmakers quote.
  const main = [...lines].filter(([, l]) => l.over.length && l.under.length).sort((a, b) => b[1].over.length - a[1].over.length)[0];
  if (main) markets.totals = { line: main[0], over: toPrice(main[1].over), under: toPrice(main[1].under) };
  return { markets, oddsAt };
}

/** Merges the three sources of truth for one sport into normalised matches. */
export function mergeFeed({ odds, scores, known }, now) {
  const merged = new Map();
  const base = (event) => ({
    id: `toa-${event.id}`,
    sport: sportOf(event.sport_key),
    league: event.sport_title,
    home: event.home_team,
    away: event.away_team,
    startsAt: Date.parse(event.commence_time),
    status: Date.parse(event.commence_time) <= now ? 'live' : 'upcoming',
    homeScore: null, awayScore: null, minute: null, detail: null, markets: {}, oddsAt: 0,
    meta: { sportKey: event.sport_key },
  });

  // Matches missing from a fresh odds response keep their scores but lose their prices.
  for (const m of known) {
    merged.set(m.id, { ...m, status: m.startsAt <= now ? 'live' : 'upcoming', ...(odds ? { markets: {}, oddsAt: 0 } : {}) });
  }
  for (const event of odds ?? []) {
    const m = { ...base(event), ...normalizeOdds(event) };
    const old = merged.get(m.id);
    merged.set(m.id, { ...m, homeScore: old?.homeScore ?? null, awayScore: old?.awayScore ?? null });
  }
  for (const event of scores ?? []) {
    const m = merged.get(`toa-${event.id}`) ?? base(event);
    const scoreOf = (team) => {
      const value = Number.parseInt(event.scores?.find((s) => s.name === team)?.score, 10);
      return Number.isNaN(value) ? null : value;
    };
    m.homeScore = scoreOf(event.home_team) ?? m.homeScore;
    m.awayScore = scoreOf(event.away_team) ?? m.awayScore;
    if (event.completed && m.homeScore !== null && m.awayScore !== null) {
      m.status = 'finished';
      m.markets = {};
      m.finishedAt = Date.parse(event.last_update) || now;
    }
    merged.set(m.id, m);
  }
  // The scores feed only reaches back three days, so older ones will never resolve.
  for (const m of merged.values()) {
    if (m.status === 'live' && now - m.startsAt > 3 * DAY) Object.assign(m, { status: 'cancelled', markets: {} });
  }
  return [...merged.values()];
}

export function createOddsApi({ key, sports, region, pollSeconds, store, fetchImpl = fetch, log = console }) {
  if (!key) throw new Error('PROVIDER=the-odds-api needs ODDS_API_KEY');
  let timer;
  let stopped = false;
  const seen = new Set();

  async function call(path) {
    const response = await fetchImpl(`${HOST}/${path}`, { headers: { 'x-api-key': key }, signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const remaining = response.headers.get('x-requests-remaining');
    if (remaining !== null && Number(remaining) < 50) log.warn(`The Odds API: only ${remaining} credits left`);
    return response.json();
  }

  async function poll() {
    for (const sport of sports) {
      const slug = encodeURIComponent(sport);
      const mine = () => store.active('the-odds-api')
        .map((row) => ({ ...store.serialize(row), oddsAt: row.odds_at, meta: JSON.parse(row.meta) }))
        .filter((m) => m.meta.sportKey === sport);
      // Scores cost credits, so ask only when a match is awaiting a result.
      const needScores = !seen.has(sport) || mine().some((m) => m.startsAt <= Date.now());
      const [odds, scores] = await Promise.allSettled([
        call(`${slug}/odds?regions=${encodeURIComponent(region)}&markets=h2h,totals&oddsFormat=decimal`),
        needScores ? call(`${slug}/scores?daysFrom=3`) : Promise.resolve(null),
      ]);
      for (const [name, r] of [['odds', odds], ['scores', scores]]) {
        if (r.status === 'rejected') log.error(`The Odds API ${sport} ${name}: ${r.reason.message}`);
      }
      if (scores.status === 'fulfilled') seen.add(sport);
      const now = Date.now();
      store.upsert('the-odds-api', mergeFeed({ odds: odds.value ?? null, scores: scores.value ?? null, known: mine() }, now), now);
    }
  }

  async function loop() {
    try { await poll(); } catch (error) { log.error('odds poll failed:', error); }
    if (!stopped) timer = setTimeout(loop, pollSeconds * 1000);
  }

  return {
    name: 'the-odds-api',
    simulated: false,
    start: loop,
    stop() { stopped = true; clearTimeout(timer); },
    poll,
  };
}
