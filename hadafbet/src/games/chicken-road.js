import { randomInt } from 'node:crypto';
import { AppError } from '../errors.js';
import { rules } from '../config.js';
import { parseStake } from '../shared/bets.js';
import { CHANCE_MAX, CHANCE_MIN, DIFFICULTIES, LANES, multipliersFor, payoutFor } from '../shared/chicken-road.js';

/** What the player may see of a round. The lane results stay on the server. */
export function publicRound(round) {
  if (!round) return null;
  const base = { stake: round.stake, difficulty: round.difficulty, chance: round.chance, step: round.step, lanes: round.lanes, multipliers: round.multipliers };
  if (round.status === 'active') return { ...base, active: true };
  return { ...base, active: false, result: round.result, hitAt: round.hitAt ?? null, payout: round.payout ?? 0 };
}

export function createChickenRoad(db, wallet, auth, referrals, rng = randomInt) {
  async function readRound(userId, lock = false) {
    const row = await db.get(`SELECT state FROM chicken_rounds WHERE user_id = $1${lock ? ' FOR UPDATE' : ''}`, userId);
    return row ? row.state : null;
  }

  async function saveRound(userId, round) {
    await db.run(
      `INSERT INTO chicken_rounds (user_id, state, updated_at) VALUES ($1,$2,$3)
       ON CONFLICT (user_id) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at`,
      userId, JSON.stringify(round), Date.now(),
    );
  }

  /** Pays a finished round, records it and clears the table. Call inside a transaction. */
  async function finish(userId, round, result) {
    const payout = result === 'lost' ? 0 : Math.min(rules.maxPayout, payoutFor(round.stake, round.multipliers[round.step - 1]));
    if (payout > 0) await wallet.move(userId, payout, 'chicken_win', `chicken-road:${Date.now()}:${randomInt(1e9)}`);
    const { id } = await db.get(
      'INSERT INTO game_rounds (user_id, game, stake, payout, outcome, created_at) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
      userId, 'chicken-road', round.stake, payout,
      JSON.stringify({ difficulty: round.difficulty, chance: round.chance, step: round.step, result, hitAt: round.hitAt ?? null }),
      Date.now(),
    );
    await referrals.onWager(userId, round.stake, 'game', id);
    await db.run('DELETE FROM chicken_rounds WHERE user_id = $1', userId);
    return { ...round, status: 'done', result, payout };
  }

  const response = async (userId, round) => ({
    round: publicRound(round),
    balance: (await auth.userById(userId)).balance,
  });

  async function start(userId, body) {
    const stake = parseStake(body.stake);
    const key = String(body.difficulty ?? 'easy');
    const preset = Object.hasOwn(DIFFICULTIES, key) ? DIFFICULTIES[key] : null;
    if (!preset) throw new AppError('مستوى الصعوبة غير صالح', 400);
    let chance = preset.chance;
    if (key === 'custom') {
      chance = Number(body.chance);
      if (!Number.isInteger(chance) || chance < CHANCE_MIN || chance > CHANCE_MAX) {
        throw new AppError(`نسبة الاصطدام بين ${CHANCE_MIN}% و ${CHANCE_MAX}%`, 400);
      }
    }
    const round = await db.tx(async () => {
      const existing = await readRound(userId, true);
      if (existing && existing.status === 'active') throw new AppError('لديك جولة جارية. أكملها أولًا', 409);
      await wallet.move(userId, -stake, 'chicken_bet', `chicken-road:${Date.now()}:${randomInt(1e9)}`);
      const hits = Array.from({ length: LANES }, () => rng(0, 100) < chance);
      const state = {
        stake, difficulty: key, chance, lanes: LANES, multipliers: multipliersFor(chance),
        hits, step: 0, status: 'active', hitAt: null, payout: 0,
      };
      await saveRound(userId, state);
      return state;
    });
    return response(userId, round);
  }

  async function step(userId) {
    const round = await db.tx(async () => {
      const state = await readRound(userId, true);
      if (!state || state.status !== 'active') throw new AppError('لا توجد جولة جارية', 409);
      if (state.step >= state.lanes) throw new AppError('وصلت إلى آخر طريق. اسحب أرباحك', 409);
      state.step += 1;
      if (state.hits[state.step - 1]) {
        state.hitAt = state.step;
        return finish(userId, state, 'lost');
      }
      if (state.step >= state.lanes) return finish(userId, state, 'crossed');
      await saveRound(userId, state);
      return state;
    });
    return response(userId, round);
  }

  async function cashout(userId) {
    const round = await db.tx(async () => {
      const state = await readRound(userId, true);
      if (!state || state.status !== 'active') throw new AppError('لا توجد جولة جارية', 409);
      if (state.step < 1) throw new AppError('اعبر طريقًا واحدًا على الأقل قبل السحب', 409);
      return finish(userId, state, 'cashed');
    });
    return response(userId, round);
  }

  async function state(userId) {
    const round = await readRound(userId);
    const user = await auth.userById(userId);
    return { round: round && round.status === 'active' ? publicRound(round) : null, balance: user.balance };
  }

  return { start, step, cashout, state };
}
