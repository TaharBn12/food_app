import { randomInt } from 'node:crypto';
import { AppError } from '../errors.js';
import { POINT, rules } from '../config.js';

/** 5 reels × 3 rows, 10 symbols, 20 paylines. Same paylines as the Phaser slot client. */
export const COINS = [10, 20, 30, 40, 50];
export const MAX_LINES = 20;

/**
 * Pay values per symbol in coins for 3, 4 and 5 matching symbols from the left.
 * They return about 96.4% of the stake to the player over time.
 */
export const PAYVALUES = [
  [350, 525, 700],
  [175, 350, 525],
  [88, 175, 350],
  [88, 175, 350],
  [53, 88, 175],
  [35, 70, 123],
  [35, 53, 88],
  [35, 53, 70],
  [18, 35, 70],
  [11, 28, 63],
];

export const PAYLINES = [
  [1, 1, 1, 1, 1], [0, 0, 0, 0, 0], [2, 2, 2, 2, 2], [0, 1, 2, 1, 0], [2, 1, 0, 1, 2],
  [1, 0, 0, 0, 1], [1, 2, 2, 2, 1], [0, 0, 1, 2, 2], [2, 2, 1, 0, 0], [1, 2, 1, 0, 1],
  [1, 0, 1, 2, 1], [0, 1, 1, 1, 0], [2, 1, 1, 1, 2], [0, 1, 0, 1, 0], [2, 1, 2, 1, 2],
  [1, 1, 0, 1, 1], [1, 1, 2, 1, 1], [0, 0, 2, 0, 0], [2, 2, 0, 2, 2], [0, 2, 2, 2, 0],
];

/** grid[reel][row] = symbol index 0..9 */
export function generateGrid(rng = randomInt) {
  const grid = [];
  for (let reel = 0; reel < 5; reel++) {
    const column = [];
    for (let row = 0; row < 3; row++) column.push(rng(0, PAYVALUES.length));
    grid.push(column);
  }
  return grid;
}

/** Payout of the active lines. Amounts are returned in hundredths of a dinar. */
export function evaluate(grid, lines, coin) {
  const winningLines = [];
  let payout = 0;
  for (let index = 0; index < Math.min(lines, PAYLINES.length); index++) {
    const rows = PAYLINES[index];
    const symbol = grid[0][rows[0]];
    let count = 1;
    for (let reel = 1; reel < rows.length; reel++) {
      if (grid[reel][rows[reel]] !== symbol) break;
      count++;
    }
    if (count < 3) continue;
    const amount = PAYVALUES[symbol][count - 3] * coin * POINT;
    payout += amount;
    winningLines.push({ line: index + 1, symbol, count, payout: amount });
  }
  return { winningLines, payout: Math.min(payout, rules.maxPayout) };
}

export function createPhaserSlots(db, wallet, auth, referrals, rng = randomInt) {
  async function spin(userId, body) {
    const coin = Number(body.coin);
    const lines = Number(body.lines);
    if (!COINS.includes(coin)) throw new AppError('قيمة القطعة غير صالحة', 400);
    if (!Number.isInteger(lines) || lines < 1 || lines > MAX_LINES) throw new AppError('عدد الخطوط غير صالح', 400);

    const demo = body.demo === true;
    const grid = generateGrid(rng);
    const { winningLines, payout } = evaluate(grid, lines, coin);
    const stake = coin * lines * POINT;

    if (demo) {
      return { grid, coin, lines, winningLines, payout, stake, demo: true, balance: null };
    }
    if (stake < rules.minStake) throw new AppError('الحد الأدنى 10 د.ج', 400);
    if (stake > rules.maxStake) throw new AppError(`الحد الأقصى للمبلغ ${rules.maxStake / POINT} د.ج`, 400);

    const roundId = await db.tx(async () => {
      const ref = `phaser-slots:${userId}:${Date.now()}`;
      await wallet.move(userId, -stake, 'phaser_slots_bet', `${ref}:bet`);
      const { id } = await db.get(
        'INSERT INTO game_rounds (user_id, game, stake, payout, outcome, created_at) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
        userId, 'phaser_slots', stake, payout, JSON.stringify({ grid, coin, lines, winningLines }), Date.now(),
      );
      if (payout > 0) await wallet.move(userId, payout, 'phaser_slots_win', `${ref}:win`);
      await referrals.onWager(userId, stake, 'game', id);
      return id;
    });
    const fresh = await db.get('SELECT balance FROM users WHERE id = $1', userId);
    return { grid, coin, lines, winningLines, payout, stake, demo: false, balance: fresh.balance, roundId };
  }

  return { spin };
}
