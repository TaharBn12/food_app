import { AppError } from './errors.js';
import { bonusRules, rules } from './config.js';
import { combinedOdds, gradeSelection, parseStake, settlement } from './shared/bets.js';

export function createBetting(db, wallet, referrals, matches, notify = () => {}) {
  function resolveSelections(input) {
    if (!Array.isArray(input) || !input.length) throw new AppError('قسيمتك فارغة');
    if (input.length > rules.maxSelections) throw new AppError(`الحد الأقصى ${rules.maxSelections} اختيارًا في القسيمة`);
    const changed = [];
    const selections = input.map((raw) => {
      const { matchId, market, selection } = raw ?? {};
      const match = typeof matchId === 'string' ? matches.find(matchId) : undefined;
      if (!match) throw new AppError('إحدى المباريات لم تعد متاحة', 409, { matchId });
      const group = Object.hasOwn(match.markets, market) ? match.markets[market] : null;
      const price = group && selection !== 'line' && Object.hasOwn(group, selection) ? group[selection] : null;
      if (!matches.isOpen(match) || !price) {
        throw new AppError(`التوقع مغلق حاليًا على ${match.home} - ${match.away}`, 409, { matchId });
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

  /** The bonus account only pays for a 3-match combined slip on result or double chance, each at 1.40 or more. */
  function checkBonus(selections, multi) {
    if (!multi || selections.length !== bonusRules.legs) {
      throw new AppError(`قسيمة رصيد المكافأة تحتاج ${bonusRules.legs} مباريات في قسيمة مجمعة`);
    }
    if (selections.some((s) => s.odds < bonusRules.minOdds)) {
      throw new AppError(`كل اختيار في قسيمة المكافأة يجب أن يكون بسعر ${bonusRules.minOdds} أو أكثر`);
    }
    if (selections.some((s) => !bonusRules.markets.includes(s.market))) {
      throw new AppError('رصيد المكافأة يُلعب فقط على نتيجة المباراة أو الفرصة المزدوجة');
    }
  }

  /** mode "single" places one bet per selection; "multi" combines them into one. */
  async function place(userId, body) {
    const stake = parseStake(body.stake);
    const requestId = String(body.requestId ?? '');
    const useBonus = body.useBonus === true;
    if (!/^[\w-]{8,64}$/.test(requestId)) throw new AppError('طلب غير صالح');

    return db.tx(async () => {
      await db.get('SELECT id FROM users WHERE id = $1 FOR UPDATE', userId); // one bet at a time per player
      const repeated = await db.get('SELECT id FROM bets WHERE user_id = $1 AND request_id = $2', userId, `${requestId}:0`);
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
      if (useBonus) {
        checkBonus(selections, multi);
        const { bonus_balance: bonusBalance } = await db.get('SELECT bonus_balance FROM users WHERE id = $1', userId);
        if (bonusBalance < stake) throw new AppError('رصيد المكافأة غير كافٍ لهذا المبلغ', 402);
      }
      const fundedBy = useBonus ? 'bonus' : 'main';
      const betIds = [];
      for (const [i, group] of (multi ? [selections] : selections.map((s) => [s])).entries()) {
        const odds = combinedOdds(group);
        const { id: betId } = await db.get(
          'INSERT INTO bets (user_id, request_id, stake, odds, funded_by, created_at) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
          userId, `${requestId}:${i}`, stake, odds, fundedBy, Date.now(),
        );
        for (const s of group) {
          await db.run('INSERT INTO bet_selections (bet_id, match_id, market, selection, line, odds) VALUES ($1,$2,$3,$4,$5,$6)',
            betId, s.matchId, s.market, s.selection, s.line, s.odds);
        }
        await wallet.move(userId, -stake, useBonus ? 'bet_bonus' : 'bet', `bet:${betId}`, fundedBy);
        betIds.push(betId);
      }
      return { betIds };
    });
  }

  async function settleBet(betId) {
    const bet = await db.get("SELECT * FROM bets WHERE id = $1 AND status = 'open' FOR UPDATE", betId);
    if (!bet) return;
    const legs = await db.all('SELECT odds, result FROM bet_selections WHERE bet_id = $1', betId);
    const outcome = settlement(bet, legs);
    if (!outcome) return;
    const { status, payout } = outcome;

    await db.run('UPDATE bets SET status = $1, payout = $2, settled_at = $3 WHERE id = $4', status, payout, Date.now(), betId);
    // A void bonus bet goes back to the bonus account; winnings go to the main balance.
    const bucket = bet.funded_by === 'bonus' && status === 'void' ? 'bonus' : 'main';
    if (payout) await wallet.move(bet.user_id, payout, status === 'void' ? 'bet_void' : 'bet_win', `bet:${betId}`, bucket);
    if (status !== 'void') await referrals.onWager(bet.user_id, bet.stake, 'bet', betId);
    db.afterCommit(() => notify(bet.user_id, { betId, status, payout }));
  }

  function settleMatch({ id, status, home, away }) {
    return db.tx(async () => {
      const open = await db.all("SELECT * FROM bet_selections WHERE match_id = $1 AND result = 'open'", id);
      const noResult = status === 'cancelled' || home == null || away == null;
      for (const s of open) {
        await db.run('UPDATE bet_selections SET result = $1 WHERE id = $2', noResult ? 'void' : gradeSelection(s, home, away), s.id);
      }
      for (const betId of new Set(open.map((s) => s.bet_id))) await settleBet(betId);
    });
  }

  /** Settles bets left open if the server stopped between a result and its payout. */
  async function sweep() {
    const late = await db.all(
      `SELECT DISTINCT m.id, m.status, m.home_score AS home, m.away_score AS away FROM bet_selections s JOIN matches m ON m.id = s.match_id
       WHERE s.result = 'open' AND m.status IN ('finished','cancelled')`);
    for (const match of late) await settleMatch(match);
  }

  async function forUser(userId) {
    const bets = await db.all('SELECT id, stake, odds, status, payout, funded_by, created_at, settled_at FROM bets WHERE user_id = $1 ORDER BY id DESC LIMIT 100', userId);
    const legs = await db.all(
      `SELECT s.bet_id, s.match_id, s.market, s.selection, s.line, s.odds, s.result, m.home, m.away, m.home_logo, m.away_logo,
              m.league, m.sport, m.status AS match_status, m.home_score, m.away_score
       FROM bet_selections s JOIN matches m ON m.id = s.match_id WHERE s.bet_id = ANY($1::bigint[]) ORDER BY s.id`, bets.map((b) => b.id));
    return bets.map((bet) => ({ ...bet, selections: legs.filter((l) => l.bet_id === bet.id) }));
  }

  return { place, settleMatch, sweep, forUser };
}
