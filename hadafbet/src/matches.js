import { config } from './config.js';

const DAY = 86_400_000;
const HISTORY_EVERY = 20_000;

/** Decides a selection from the final score. Two-way ties and pushes are void. */
export function gradeSelection({ market, selection, line }, home, away) {
  const win = (condition) => (condition ? 'won' : 'lost');
  if (market === 'h2h') {
    const actual = home > away ? 'home' : away > home ? 'away' : 'draw';
    if (actual === 'draw' && line === 2) return 'void'; // two-way market: no draw on offer
    return win(actual === selection);
  }
  if (market === 'dc') {
    return win({ '1X': home >= away, 12: home !== away, X2: away >= home }[selection]);
  }
  if (market === 'btts') return win((home > 0 && away > 0) === (selection === 'yes'));
  if (market === 'totals') {
    if (home + away === line) return 'void';
    return win(home + away > line === (selection === 'over'));
  }
  return 'void';
}

export function createMatchStore(db, { onChange = () => {}, onFinished = () => {} } = {}) {
  const lastHistory = new Map();

  const serialize = (row) => ({
    id: row.id,
    sport: row.sport,
    league: row.league,
    home: row.home,
    away: row.away,
    startsAt: row.starts_at,
    status: row.status,
    homeScore: row.home_score,
    awayScore: row.away_score,
    minute: row.minute,
    detail: row.detail,
    markets: JSON.parse(row.markets),
    open: isOpen(row),
  });

  function isOpen(row, now = Date.now()) {
    if (row.status === 'upcoming') return row.starts_at > now;
    return row.status === 'live' && now - row.odds_at <= config.liveOddsMaxAge;
  }

  function recordHistory(m, now) {
    const h2h = m.markets.h2h;
    if (!h2h) return;
    const last = lastHistory.get(m.id);
    const prices = [h2h.home, h2h.draw, h2h.away].map((p) => p ?? null);
    const score = `${m.homeScore}-${m.awayScore}`;
    if (last && last.prices.join() === prices.join()) return;
    if (last && last.score === score && now - last.at < HISTORY_EVERY) return;
    lastHistory.set(m.id, { at: now, prices, score });
    db.run(
      'INSERT INTO odds_history (match_id, at, minute, home_score, away_score, home, draw, away) VALUES (?,?,?,?,?,?,?,?)',
      m.id, now, m.minute ?? null, m.homeScore ?? null, m.awayScore ?? null, ...prices,
    );
  }

  /**
   * Accepts normalised matches from any provider, stores them, settles the
   * finished ones, and broadcasts the result. A finished match never reopens.
   */
  function upsert(provider, list, now = Date.now()) {
    const changed = [];
    const ended = [];
    db.tx(() => {
      for (const m of list) {
        const before = db.get('SELECT status FROM matches WHERE id = ?', m.id);
        if (before?.status === 'finished' || before?.status === 'cancelled') continue;
        const over = m.status === 'finished' || m.status === 'cancelled';
        db.run(
          `INSERT INTO matches (id, provider, sport, league, home, away, starts_at, status, home_score, away_score, minute, detail, markets, odds_at, finished_at, meta)
           VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16)
           ON CONFLICT(id) DO UPDATE SET starts_at=?7, status=?8, home_score=?9, away_score=?10, minute=?11, detail=?12,
             markets=?13, odds_at=?14, finished_at=?15, meta=?16`,
          m.id, provider, m.sport, m.league, m.home, m.away, m.startsAt, m.status,
          m.homeScore ?? null, m.awayScore ?? null, m.minute ?? null, m.detail ?? null,
          JSON.stringify(m.markets), m.oddsAt ?? now, over ? (m.finishedAt ?? now) : null,
          m.meta ? JSON.stringify(m.meta) : null,
        );
        if (over) {
          lastHistory.delete(m.id);
          onFinished({ id: m.id, status: m.status, home: m.homeScore, away: m.awayScore });
          ended.push(m.id);
        } else {
          recordHistory(m, now);
        }
        changed.push(serialize(db.get('SELECT * FROM matches WHERE id = ?', m.id)));
      }
    });
    if (changed.length) onChange(changed, ended);
    return changed;
  }

  function list(now = Date.now()) {
    return [
      ...db.all("SELECT * FROM matches WHERE status IN ('live','upcoming') AND starts_at < ? ORDER BY starts_at, id LIMIT 400", now + 7 * DAY),
      ...db.all("SELECT * FROM matches WHERE status = 'finished' ORDER BY finished_at DESC LIMIT 80"),
    ].map(serialize);
  }

  const find = (id) => db.get('SELECT * FROM matches WHERE id = ?', id);
  const history = (id) => db.all('SELECT * FROM (SELECT at, minute, home_score, away_score, home, draw, away FROM odds_history WHERE match_id = ? ORDER BY at DESC LIMIT 300) ORDER BY at', id);
  const active = (provider) => db.all("SELECT * FROM matches WHERE provider = ? AND status IN ('live','upcoming')", provider);

  /** Voids matches left behind when the operator switches provider. */
  function retireOthers(provider) {
    for (const { provider: old } of db.all('SELECT DISTINCT provider FROM matches WHERE provider != ?', provider)) {
      upsert(old, active(old).map((row) => ({ ...serialize(row), status: 'cancelled', markets: {} })));
    }
  }

  function prune(now = Date.now()) {
    db.run(
      `DELETE FROM matches WHERE status IN ('finished','cancelled') AND finished_at < ?
       AND NOT EXISTS (SELECT 1 FROM bet_selections s WHERE s.match_id = matches.id)`, now - 2 * DAY);
    db.run('DELETE FROM odds_history WHERE at < ?', now - 7 * DAY);
  }

  return { upsert, list, find, history, active, serialize, isOpen, retireOthers, prune };
}
