import { randomInt } from 'node:crypto';
import { AppError } from './errors.js';
import { parseStake } from './shared/bets.js';
import { games } from './shared/games.js';

export function createGames(db, wallet, referrals) {
  async function play(userId, name, body) {
    if (!Object.hasOwn(games, name)) throw new AppError('اللعبة غير موجودة', 404);
    const stake = parseStake(body.stake);
    return db.tx(async () => {
      const { multiplier, outcome } = games[name](body, randomInt);
      const payout = Math.floor(stake * multiplier + 1e-6);
      await wallet.move(userId, -stake, 'game');
      const { id } = await db.get(
        'INSERT INTO game_rounds (user_id, game, stake, payout, outcome, created_at) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
        userId, name, stake, payout, JSON.stringify(outcome), Date.now(),
      );
      if (payout) await wallet.move(userId, payout, 'game_win');
      await referrals.onWager(userId, stake, 'game', id);
      return { outcome, payout, balance: (await db.get('SELECT balance FROM users WHERE id = $1', userId)).balance };
    });
  }
  return { play };
}
