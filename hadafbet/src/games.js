import { randomInt } from 'node:crypto';
import { AppError } from './errors.js';
import { parseStake } from './betting.js';

const RETURN = 0.97; // average share of the stake paid back

/** Each game validates its input and returns { multiplier, outcome }. */
export const games = {
  rocket(input, rand = randomInt) {
    const target = Math.round(Number(input.target) * 100) / 100;
    if (!(target >= 1.1 && target <= 100)) throw new AppError('اختر مضاعفًا بين 1.10 و 100');
    // P(crash >= t) = RETURN / t
    const u = (rand(1_000_000) + 1) / 1_000_000;
    const crash = Math.max(1, Math.floor((RETURN / u) * 100) / 100);
    const won = crash >= target;
    return { multiplier: won ? target : 0, outcome: { target, crash: Math.min(crash, 1000) } };
  },
  dice(input, rand = randomInt) {
    const chance = Number(input.chance);
    if (!Number.isInteger(chance) || chance < 5 || chance > 90) throw new AppError('اختر نسبة بين 5 و 90');
    const roll = rand(100) + 1;
    return { multiplier: roll <= chance ? Math.floor((RETURN * 10_000) / chance) / 100 : 0, outcome: { chance, roll } };
  },
  penalty(input, rand = randomInt) {
    const corners = ['right', 'center', 'left'];
    if (!corners.includes(input.corner)) throw new AppError('اختر زاوية التسديد');
    const keeper = corners[rand(3)];
    return { multiplier: keeper === input.corner ? 0 : 1.45, outcome: { corner: input.corner, keeper } };
  },
};

export function createGames(db, wallet, referrals) {
  function play(userId, name, body) {
    if (!Object.hasOwn(games, name)) throw new AppError('اللعبة غير موجودة', 404);
    const stake = parseStake(body.stake);
    return db.tx(() => {
      const { multiplier, outcome } = games[name](body);
      const payout = Math.floor(stake * multiplier + 1e-6);
      wallet.move(userId, -stake, 'game');
      const { lastInsertRowid } = db.run(
        'INSERT INTO game_rounds (user_id, game, stake, payout, outcome, created_at) VALUES (?,?,?,?,?,?)',
        userId, name, stake, payout, JSON.stringify(outcome), Date.now(),
      );
      if (payout) wallet.move(userId, payout, 'game_win');
      referrals.onWager(userId, stake, 'game', Number(lastInsertRowid));
      return { outcome, payout, balance: db.get('SELECT balance FROM users WHERE id = ?', userId).balance };
    });
  }
  return { play };
}
