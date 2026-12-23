import { AppError } from './errors.js';
import { POINT, rules } from './config.js';
import { gradeSelection } from './matches.js';

const round2 = (n) => Math.round(n * 100) / 100;

export function parseStake(value) {
  const stake = Math.round(Number(value) * POINT);
  if (!Number.isFinite(stake) || stake < rules.minStake) throw new AppError(`أقل مبلغ للتوقع ${rules.minStake / POINT} نقاط`);
  if (stake > rules.maxStake) throw new AppError(`أعلى مبلغ للتوقع ${rules.maxStake / POINT} نقطة`);
  return stake;
}

export function createBetting(db, wallet, referrals, matches, notify = () => {}) {
  function resolveSelections(input) {
    if (!Array.isArray(input) || !input.length) throw new AppError('قسيمتك فارغة');
    if (input.length > rules.maxSelections) throw new AppError(`الحد الأقصى ${rules.maxSelections} اختيارًا في القسيمة`);
    const changed = [];
    const selections = input.map((raw) => {
      const { matchId, market, selection } = raw ?? {};
      const row = typeof matchId === 'string' ? matches.find(matchId) : undefined;
      if (!row) throw new AppError('إحدى المباريات لم تعد متاحة', 409, { matchId });
      const offers = JSON.parse(row.markets);
      const group = Object.hasOwn(offers, market) ? offers[market] : null;
      const price = group && selection !== 'line' && Object.hasOwn(group, selection) ? group[selection] : null;
      if (!matches.isOpen(row) || !price) {
        throw new AppError(`التوقع مغلق حاليًا على ${row.home} - ${row.away}`, 409, { matchId });
      }
      const offeredLine = group.line ?? null;
      if (price !== Number(raw.odds) || offeredLine !== (raw.line ?? null)) {
        changed.push({ matchId, market, selection, odds: price, line: offeredLine });
      }
      // For h2h, `line` stores the number of outcomes so ties settle correctly.
      const line = market === 'h2h' ? (group.draw === undefined ? 2 : 3) : offeredLine;
      return { matchId, market, selection, odds: price, line };
    });
    return { selections, changed };
  }

  /** mode "single" places one bet per selection; "multi" combines them into one. */
  function place(userId, body) {
    const stake = parseStake(body.stake);
    const requestId = String(body.requestId ?? '');
    if (!/^[\w-]{8,64}$/.test(requestId)) throw new AppError('طلب غير صالح');

    return db.tx(() => {
      const repeated = db.get('SELECT id FROM bets WHERE user_id = ? AND request_id = ?', userId, `${requestId}:0`);
      if (repeated) return { repeated: true };

      const { selections, changed } = resolveSelections(body.selections);
      if (changed.length && body.acceptChanges !== true) {
        throw new AppError('تغيرت الأسعار. راجع القسيمة ثم أكّد مرة أخرى', 409, { changed });
      }
      if (new Set(selections.map((s) => `${s.matchId}|${s.market}|${s.selection}`)).size !== selections.length) {
        throw new AppError('يوجد اختيار مكرر في القسيمة');
      }
      const multi = body.mode === 'multi' && selections.length > 1;
      if (multi && new Set(selections.map((s) => s.matchId)).size !== selections.length) {
        throw new AppError('لا يمكن جمع اختيارين من المباراة نفسها في قسيمة مجمعة');
      }
      const betIds = (multi ? [selections] : selections.map((s) => [s])).map((group, i) => {
        const odds = round2(group.reduce((total, s) => total * s.odds, 1));
        const { lastInsertRowid } = db.run(
          'INSERT INTO bets (user_id, request_id, stake, odds, created_at) VALUES (?,?,?,?,?)',
          userId, `${requestId}:${i}`, stake, odds, Date.now(),
        );
        const betId = Number(lastInsertRowid);
        for (const s of group) {
          db.run('INSERT INTO bet_selections (bet_id, match_id, market, selection, line, odds) VALUES (?,?,?,?,?,?)',
            betId, s.matchId, s.market, s.selection, s.line, s.odds);
        }
        wallet.move(userId, -stake, 'bet', `bet:${betId}`);
        return betId;
      });
      return { betIds };
    });
  }

  function settleBet(betId) {
    const bet = db.get("SELECT * FROM bets WHERE id = ? AND status = 'open'", betId);
    if (!bet) return;
    const legs = db.all('SELECT odds, result FROM bet_selections WHERE bet_id = ?', betId);
    const lost = legs.some((l) => l.result === 'lost');
    if (!lost && legs.some((l) => l.result === 'open')) return;

    const live = legs.filter((l) => l.result === 'won');
    const status = lost ? 'lost' : live.length ? 'won' : 'void';
    const odds = live.length === legs.length ? bet.odds : round2(live.reduce((t, l) => t * l.odds, 1));
    const payout = status === 'lost' ? 0 : status === 'void' ? bet.stake : Math.min(rules.maxPayout, Math.floor(bet.stake * odds + 1e-6));

    db.run('UPDATE bets SET status = ?, payout = ?, settled_at = ? WHERE id = ?', status, payout, Date.now(), betId);
    if (payout) wallet.move(bet.user_id, payout, status === 'void' ? 'bet_void' : 'bet_win', `bet:${betId}`);
    if (status !== 'void') referrals.onWager(bet.user_id, bet.stake, 'bet', betId);
    notify(bet.user_id, { betId, status, payout });
  }

  function settleMatch({ id, status, home, away }) {
    db.tx(() => {
      const open = db.all("SELECT * FROM bet_selections WHERE match_id = ? AND result = 'open'", id);
      const noResult = status === 'cancelled' || home == null || away == null;
      for (const s of open) {
        db.run('UPDATE bet_selections SET result = ? WHERE id = ?', noResult ? 'void' : gradeSelection(s, home, away), s.id);
      }
      for (const betId of new Set(open.map((s) => s.bet_id))) settleBet(betId);
    });
  }

  function forUser(userId) {
    const bets = db.all('SELECT id, stake, odds, status, payout, created_at, settled_at FROM bets WHERE user_id = ? ORDER BY id DESC LIMIT 100', userId);
    return bets.map((bet) => ({
      ...bet,
      selections: db.all(
        `SELECT s.match_id, s.market, s.selection, s.line, s.odds, s.result, m.home, m.away, m.league, m.sport,
                m.status AS match_status, m.home_score, m.away_score
         FROM bet_selections s JOIN matches m ON m.id = s.match_id WHERE s.bet_id = ? ORDER BY s.id`, bet.id),
    }));
  }

  return { place, settleMatch, forUser };
}
