import { config } from './config.js';
import { deriveMarkets } from './shared/markets.js';

const DAY = 86_400_000;
const HOUR = 3_600_000;
const over = (m) => m.status === 'finished' || m.status === 'cancelled';

const COLUMNS = `id text, provider text, sport text, league text, home text, away text, "homeLogo" text, "awayLogo" text, "startsAt" bigint,
  status text, "homeScore" bigint, "awayScore" bigint, minute bigint, detail text, markets jsonb, "oddsAt" bigint, "finishedAt" bigint, meta jsonb`;
const FROM_ROW = `id, provider, sport, league, home, away, home_logo AS "homeLogo", away_logo AS "awayLogo", starts_at AS "startsAt", status,
  home_score AS "homeScore", away_score AS "awayScore", minute, detail, markets, odds_at AS "oddsAt", finished_at AS "finishedAt", meta`;

/**
 * Holds current matches in memory, so pages and bets never wait for the database,
 * and saves every change to it. Call load() once before use.
 */
export function createMatchStore(db, { onChange = () => {}, onFinished = async () => {} } = {}) {
  const rows = new Map();
  const lastPrices = new Map();

  /** Prices we have not confirmed for an hour are not on sale. */
  function isOpen(m, now = Date.now()) {
    if (m.status === 'upcoming') return m.startsAt > now && now - m.seenAt <= HOUR;
    return m.status === 'live' && now - m.oddsAt <= config.liveOddsMaxAge;
  }
  const serialize = (m) => ({
    id: m.id, sport: m.sport, league: m.league, home: m.home, away: m.away, homeLogo: m.homeLogo, awayLogo: m.awayLogo,
    startsAt: m.startsAt, status: m.status, homeScore: m.homeScore, awayScore: m.awayScore, minute: m.minute, detail: m.detail,
    markets: m.markets, open: isOpen(m), computed: Boolean(m.meta?.computed),
  });

  async function load(now = Date.now()) {
    const saved = await db.all(`SELECT ${FROM_ROW} FROM matches WHERE status IN ('live','upcoming') OR finished_at > $1`, now - 4 * DAY);
    for (const m of saved) rows.set(m.id, { ...m, seenAt: 0 });
  }

  function historyRow(m, now) {
    const h2h = m.markets.h2h;
    if (!h2h || over(m)) return null;
    const prices = [h2h.home, h2h.draw, h2h.away].map((p) => p ?? null);
    if (lastPrices.get(m.id) === prices.join()) return null;
    return { match_id: m.id, at: now, home: prices[0], draw: prices[1], away: prices[2] };
  }

  /**
   * Accepts normalised matches from any provider, stores them, settles the
   * finished ones, and broadcasts the result. A finished match never reopens.
   */
  async function upsert(provider, list, now = Date.now()) {
    const next = [];
    for (const m of new Map(list.map((item) => [item.id, item])).values()) {
      const before = rows.get(m.id);
      if (before && over(before)) continue;
      const row = {
        id: m.id, provider, sport: m.sport, league: m.league, home: m.home, away: m.away, homeLogo: m.homeLogo ?? null, awayLogo: m.awayLogo ?? null,
        startsAt: m.startsAt, status: m.status, homeScore: m.homeScore ?? null, awayScore: m.awayScore ?? null, minute: m.minute ?? null,
        detail: m.detail ?? null, markets: over(m) ? (m.markets ?? {}) : deriveMarkets(m.markets, m.sport), oddsAt: m.oddsAt ?? now, finishedAt: over(m) ? (m.finishedAt ?? now) : null, meta: m.meta ?? null, seenAt: now,
      };
      const visible = JSON.stringify(serialize(row));
      next.push({ row, changed: !before || before.shown !== visible });
      row.shown = visible;
    }
    const changed = next.filter((n) => n.changed).map((n) => n.row);
    const ended = changed.filter(over);
    const history = changed.map((m) => historyRow(m, now)).filter(Boolean);
    if (changed.length) {
      await db.tx(async () => {
        await db.run(
          `INSERT INTO matches (id, provider, sport, league, home, away, home_logo, away_logo, starts_at, status, home_score, away_score, minute, detail, markets, odds_at, finished_at, meta)
           SELECT * FROM jsonb_to_recordset($1::jsonb) AS r(${COLUMNS})
           ON CONFLICT (id) DO UPDATE SET league = excluded.league, home = excluded.home, away = excluded.away, home_logo = excluded.home_logo,
             away_logo = excluded.away_logo, starts_at = excluded.starts_at, status = excluded.status, home_score = excluded.home_score,
             away_score = excluded.away_score, minute = excluded.minute, detail = excluded.detail, markets = excluded.markets,
             odds_at = excluded.odds_at, finished_at = excluded.finished_at, meta = excluded.meta
           WHERE matches.status NOT IN ('finished','cancelled')`, JSON.stringify(changed));
        if (history.length) {
          await db.run('INSERT INTO odds_history SELECT * FROM jsonb_to_recordset($1::jsonb) AS r(match_id text, at bigint, home float8, draw float8, away float8)', JSON.stringify(history));
        }
        for (const m of ended) await onFinished({ id: m.id, status: m.status, home: m.homeScore, away: m.awayScore });
      });
    }
    // Memory follows only after the database accepted the change; a failure is retried on the next poll.
    for (const { row } of next) rows.set(row.id, row);
    for (const h of history) lastPrices.set(h.match_id, [h.home, h.draw, h.away].join());
    for (const m of ended) lastPrices.delete(m.id);
    if (changed.length) onChange(changed.map(serialize));
    return changed;
  }

  function list(now = Date.now()) {
    const all = [...rows.values()];
    return [
      ...all.filter((m) => !over(m) && m.startsAt < now + 70 * DAY).sort((a, b) => a.startsAt - b.startsAt || (a.id < b.id ? -1 : 1)).slice(0, 5000),
      ...all.filter((m) => m.status === 'finished').sort((a, b) => b.startsAt - a.startsAt).slice(0, 400),
    ].map(serialize);
  }

  const find = (id) => rows.get(id);
  const history = (id) => db.all('SELECT * FROM (SELECT at, home, draw, away FROM odds_history WHERE match_id = $1 ORDER BY at DESC LIMIT 300) h ORDER BY at', id);
  const active = (provider) => [...rows.values()].filter((m) => m.provider === provider && !over(m));

  /** Voids matches left behind when the operator switches provider. */
  async function retireOthers(provider) {
    const left = [...rows.values()].filter((m) => m.provider !== provider && !over(m));
    for (const old of new Set(left.map((m) => m.provider))) {
      await upsert(old, left.filter((m) => m.provider === old).map((m) => ({ ...m, status: 'cancelled', markets: {} })));
    }
  }

  async function prune(now = Date.now()) {
    for (const m of rows.values()) if (over(m) && m.finishedAt < now - 4 * DAY) rows.delete(m.id);
    await db.run(
      `DELETE FROM matches WHERE status IN ('finished','cancelled') AND finished_at < $1
       AND NOT EXISTS (SELECT 1 FROM bet_selections s WHERE s.match_id = matches.id)`, now - 5 * DAY);
    await db.run('DELETE FROM odds_history WHERE at < $1', now - 7 * DAY);
  }

  return { load, upsert, list, find, history, active, serialize, isOpen, retireOthers, prune };
}
