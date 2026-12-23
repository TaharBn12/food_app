import { AppError } from './errors.js';
import { rules } from './config.js';

const DAY = 86_400_000;

export function createWallet(db) {
  /** Moves `amount` into (or out of) the wallet and writes the ledger row. */
  function move(userId, amount, type, ref = null) {
    return db.tx(() => {
      const user = db.get('SELECT balance FROM users WHERE id = ?', userId);
      const balance = user.balance + amount;
      if (balance < 0) throw new AppError('رصيدك من النقاط غير كافٍ', 402);
      db.run('UPDATE users SET balance = ? WHERE id = ?', balance, userId);
      db.run(
        'INSERT INTO transactions (user_id, type, amount, balance_after, ref, created_at) VALUES (?,?,?,?,?,?)',
        userId, type, amount, balance, ref, Date.now(),
      );
      return balance;
    });
  }

  function refill(userId) {
    return db.tx(() => {
      const user = db.get('SELECT balance, last_refill_at FROM users WHERE id = ?', userId);
      if (user.balance >= rules.refillBelow) throw new AppError('التعبئة المجانية متاحة عندما ينزل رصيدك تحت 100 نقطة');
      if (Date.now() - user.last_refill_at < DAY) throw new AppError('استعملت التعبئة المجانية خلال آخر 24 ساعة');
      db.run('UPDATE users SET last_refill_at = ? WHERE id = ?', Date.now(), userId);
      return move(userId, rules.refillTo - user.balance, 'refill');
    });
  }

  const history = (userId) =>
    db.all('SELECT id, type, amount, balance_after, created_at FROM transactions WHERE user_id = ? ORDER BY id DESC LIMIT 50', userId);

  return { move, refill, history };
}
