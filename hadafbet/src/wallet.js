import { AppError } from './errors.js';
import { rules } from './config.js';

const DAY = 86_400_000;

export function createWallet(db) {
  /** Moves `amount` into (or out of) the wallet and writes the ledger row. */
  function move(userId, amount, type, ref = null) {
    return db.tx(async () => {
      const row = await db.get('UPDATE users SET balance = balance + $1 WHERE id = $2 AND balance + $1 >= 0 RETURNING balance', amount, userId);
      if (!row) throw new AppError('رصيدك من النقاط غير كافٍ', 402);
      await db.run(
        'INSERT INTO transactions (user_id, type, amount, balance_after, ref, created_at) VALUES ($1,$2,$3,$4,$5,$6)',
        userId, type, amount, row.balance, ref, Date.now(),
      );
      return row.balance;
    });
  }

  function refill(userId) {
    return db.tx(async () => {
      const user = await db.get('SELECT balance, last_refill_at FROM users WHERE id = $1 FOR UPDATE', userId);
      if (user.balance >= rules.refillBelow) throw new AppError('التعبئة المجانية متاحة عندما ينزل رصيدك تحت 100 نقطة');
      if (Date.now() - user.last_refill_at < DAY) throw new AppError('استعملت التعبئة المجانية خلال آخر 24 ساعة');
      await db.run('UPDATE users SET last_refill_at = $1 WHERE id = $2', Date.now(), userId);
      return move(userId, rules.refillTo - user.balance, 'refill');
    });
  }

  const history = (userId) =>
    db.all('SELECT id, type, amount, balance_after, created_at FROM transactions WHERE user_id = $1 ORDER BY id DESC LIMIT 50', userId);

  return { move, refill, history };
}
