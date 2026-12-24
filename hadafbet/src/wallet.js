import { AppError } from './errors.js';

export function createWallet(db) {
  /** Moves `amount` into (or out of) the main or bonus balance and writes the ledger row. */
  function move(userId, amount, type, ref = null, bucket = 'main') {
    const column = bucket === 'bonus' ? 'bonus_balance' : 'balance';
    return db.tx(async () => {
      const row = await db.get(`UPDATE users SET ${column} = ${column} + $1 WHERE id = $2 AND ${column} + $1 >= 0 RETURNING ${column} AS balance`, amount, userId);
      if (!row) throw new AppError(bucket === 'bonus' ? 'رصيد المكافأة غير كافٍ' : 'رصيدك غير كافٍ', 402);
      await db.run(
        'INSERT INTO transactions (user_id, type, amount, balance_after, bucket, ref, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        userId, type, amount, row.balance, bucket, ref, Date.now(),
      );
      return row.balance;
    });
  }

  const history = (userId) =>
    db.all('SELECT id, type, amount, balance_after, bucket, created_at FROM transactions WHERE user_id = $1 ORDER BY id DESC LIMIT 50', userId);

  return { move, history };
}
