import { createCrash } from './shared/crash.js';

/** The server's side of the crash game: stakes are taken from the wallet and finished bets recorded. */
export function createCrashGame(db, wallet, referrals, options) {
  const bank = {
    open: ({ userId, round, slot, stake, auto }) => db.tx(async () => {
      const balance = await wallet.move(userId, -stake, 'game');
      const { id } = await db.get(
        'INSERT INTO crash_bets (user_id, round, slot, stake, auto, created_at) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
        userId, round, slot, stake, auto, Date.now());
      return { id, balance };
    }),
    cancel: (bet) => db.tx(async () => {
      await take(bet.id);
      return wallet.move(bet.userId, bet.stake, 'game_void');
    }),
    close: (bet, payout, outcome) => db.tx(async () => {
      await take(bet.id);
      const balance = payout
        ? await wallet.move(bet.userId, payout, 'game_win')
        : (await db.get('SELECT balance FROM users WHERE id = $1', bet.userId)).balance;
      const { id } = await db.get(
        'INSERT INTO game_rounds (user_id, game, stake, payout, outcome, created_at) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
        bet.userId, 'rocket', bet.stake, payout, JSON.stringify(outcome), Date.now());
      await referrals.onWager(bet.userId, bet.stake, 'game', id);
      return balance;
    }),
  };
  /** An open bet leaves the table exactly once, so it is never paid twice. */
  async function take(id) {
    if (!(await db.get('DELETE FROM crash_bets WHERE id = $1 RETURNING id', id))) throw new Error(`crash bet ${id} is already closed`);
  }

  /** Returns stakes of a round cut short by a restart. */
  const refund = () => db.tx(async () => {
    for (const row of await db.all('DELETE FROM crash_bets RETURNING user_id, stake')) await wallet.move(row.user_id, row.stake, 'game_void');
  });

  const crash = createCrash({ bank, ...options });
  return { ...crash, refund, start: async () => { await refund(); await crash.start(); } };
}
