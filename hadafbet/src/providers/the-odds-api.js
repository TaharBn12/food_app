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
  const spreads = { home: [], away: [], point: null };
  const btts = { yes: [], no: [] };
  const dnb = { home: [], away: [] };
  const dc = { '1X': [], '12': [], 'X2': [] };
  const teamTotals = { home_over: [], home_under: [], away_over: [], away_under: [], line: 1.5 };
  const correct = {};
  let oddsAt = 0;
  for (const book of event.bookmakers ?? []) {
    for (const market of book.markets ?? []) {
      const updated = Date.parse(market.last_update ?? book.last_update);
      if (updated > oddsAt) oddsAt = updated;
      if (market.key === 'h2h' || market.key === 'h2h_3_way') {
        for (const outcome of market.outcomes) {
          if (!(outcome.price > 1)) continue;
          const side = outcome.name === event.home_team ? 'home' : outcome.name === event.away_team ? 'away' : outcome.name === 'Draw' ? 'draw' : null;
          if (side) h2h[side].push(outcome.price);
        }
      } else if (market.key === 'spreads') {
        for (const outcome of market.outcomes) {
          if (!(outcome.price > 1)) continue;
          if (outcome.name === event.home_team) { spreads.home.push(outcome.price); if (outcome.point !== undefined) spreads.point = outcome.point; }
          else if (outcome.name === event.away_team) { spreads.away.push(outcome.price); }
        }
      } else if (market.key === 'totals') {
        for (const outcome of market.outcomes) {
          if (!(outcome.price > 1) || outcome.point === undefined) continue;
          const line = lines.get(outcome.point) ?? { over: [], under: [] };
          line[outcome.name === 'Over' ? 'over' : 'under'].push(outcome.price);
          lines.set(outcome.point, line);
        }
      } else if (market.key === 'btts') {
        for (const outcome of market.outcomes) {
          if (!(outcome.price > 1)) continue;
          if (/^yes$/i.test(outcome.name)) btts.yes.push(outcome.price);
          else if (/^no$/i.test(outcome.name)) btts.no.push(outcome.price);
        }
      } else if (market.key === 'draw_no_bet') {
        for (const outcome of market.outcomes) {
          if (!(outcome.price > 1)) continue;
          if (outcome.name === event.home_team) dnb.home.push(outcome.price);
          else if (outcome.name === event.away_team) dnb.away.push(outcome.price);
        }
      } else if (market.key === 'double_chance') {
        for (const outcome of market.outcomes) {
          if (!(outcome.price > 1)) continue;
          const name = outcome.name.replace(/\s+/g, '');
          if (name === 'Home/Draw' || name === '1X') dc['1X'].push(outcome.price);
          else if (name === 'Home/Away' || name === '12') dc['12'].push(outcome.price);
          else if (name === 'Draw/Away' || name === 'X2') dc['X2'].push(outcome.price);
        }
      } else if (market.key === 'team_totals') {
        for (const outcome of market.outcomes) {
          if (!(outcome.price > 1)) continue;
          const side = outcome.name.toLowerCase().includes('home') ? 'home' : outcome.name.toLowerCase().includes('away') ? 'away' : null;
          const over = /^over/i.test(outcome.name) || /over/i.test(outcome.description ?? '');
          if (!side) continue;
          if (outcome.point !== undefined) teamTotals.line = outcome.point;
          if (over) teamTotals[`${side}_over`].push(outcome.price);
          else teamTotals[`${side}_under`].push(outcome.price);
        }
      } else if (market.key === 'correct_score') {
        for (const outcome of market.outcomes) {
          if (!(outcome.price > 1)) continue;
          correct[outcome.name] = correct[outcome.name] ?? [];
          correct[outcome.name].push(outcome.price);
        }
      }
    }
  }
  const markets = {};
  if (h2h.home.length && h2h.away.length) {
    markets.h2h = { home: toPrice(h2h.home), away: toPrice(h2h.away) };
    if (h2h.draw.length || event.sport_key.startsWith('soccer')) markets.h2h.draw = toPrice(h2h.draw);
  }
  const main = [...lines].filter(([, l]) => l.over.length && l.under.length).sort((a, b) => b[1].over.length - a[1].over.length)[0];
  if (main) markets.totals = { line: main[0], over: toPrice(main[1].over), under: toPrice(main[1].under) };
  if (spreads.home.length && spreads.away.length && spreads.point !== null) {
    markets.spread = { home: toPrice(spreads.home), away: toPrice(spreads.away), line: spreads.point };
  }
  if (btts.yes.length && btts.no.length) markets.btts = { yes: toPrice(btts.yes), no: toPrice(btts.no) };
  if (dnb.home.length && dnb.away.length) markets.draw_no_bet = { home: toPrice(dnb.home), away: toPrice(dnb.away) };
  if (dc['1X'].length || dc['12'].length || dc['X2'].length) {
    markets.double_chance = {};
    if (dc['1X'].length) markets.double_chance['1X'] = toPrice(dc['1X']);
    if (dc['12'].length) markets.double_chance['12'] = toPrice(dc['12']);
    if (dc['X2'].length) markets.double_chance['X2'] = toPrice(dc['X2']);
  }
  if (teamTotals.home_over.length || teamTotals.away_over.length) {
    markets.team_totals = {
      home_over: toPrice(teamTotals.home_over), home_under: toPrice(teamTotals.home_under),
      away_over: toPrice(teamTotals.away_over), away_under: toPrice(teamTotals.away_under),
      line: teamTotals.line,
    };
  }
  if (Object.keys(correct).length) {
    markets.correct_score = {};
    for (const [score, values] of Object.entries(correct)) markets.correct_score[score] = toPrice(values);
  }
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
      await store.upsert('the-odds-api', mergeFeed({ odds: odds.value ?? null, scores: scores.value ?? null, known: mine() }, now), now);
    }
  }

  async function loop() {
    try { await poll(); } catch (error) { log.error('odds poll failed:', error); }
    if (!stopped) timer = setTimeout(loop, pollSeconds * 1000);
  }

  async function enrich(matchId) {
    const match = store.find(matchId);
    if (!match || match.provider !== 'the-odds-api') return;
    if (match.markets?.btts && match.markets?.team_totals && match.markets?.correct_score) return;
    const sportKey = match.meta?.sportKey;
    const eventId = String(match.id).replace(/^toa-/, '');
    if (!sportKey || !eventId) return;
    try {
      const data = await call(`${encodeURIComponent(sportKey)}/events/${encodeURIComponent(eventId)}/odds?regions=${encodeURIComponent(region)}&markets=h2h,h2h_3_way,spreads,totals,btts,draw_no_bet,double_chance,team_totals,correct_score&oddsFormat=decimal`);
      const normalized = normalizeOdds(data);
      const merged = { ...match.markets, ...normalized.markets };
      await store.upsert('the-odds-api', [{ ...match, markets: merged, oddsAt: Date.now() }], Date.now());
    } catch (error) { log.error('odds enrich failed:', error?.message ?? error); }
  }

  return {
    name: 'the-odds-api',
    start: loop,
    stop() { stopped = true; clearTimeout(timer); },
    poll,
    enrich,
  };
}
