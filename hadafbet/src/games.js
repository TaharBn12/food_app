import { randomInt } from 'node:crypto';
import { AppError } from './errors.js';
import { parseStake } from './shared/bets.js';
import { games } from './shared/games.js';

export function createGames(db, wallet, referrals) {
  function play(userId, name, body) {
    if (!Object.hasOwn(games, name)) throw new AppError('اللعبة غير موجودة', 404);
    const stake = parseStake(body.stake);
    return db.tx(() => {
      const { multiplier, outcome } = games[name](body, randomInt);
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
