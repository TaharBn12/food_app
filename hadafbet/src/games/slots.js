import { randomInt } from 'node:crypto';
import { AppError } from '../errors.js';
import { parseStake } from '../shared/bets.js';

const SYMBOLS = [
  { id: 'CHERRY', w: 14 },
  { id: 'LEMON', w: 14 },
  { id: 'ORANGE', w: 11 },
  { id: 'PLUM', w: 9 },
  { id: 'BELL', w: 7 },
  { id: 'BAR', w: 5 },
  { id: 'SEVEN', w: 3 },
  { id: 'WILD', w: 4 },
  { id: 'SCATTER', w: 2 },
];

const PAYOUT = {
  CHERRY: [0, 0, 5, 15, 40],
  LEMON: [0, 0, 4, 12, 30],
  ORANGE: [0, 0, 6, 18, 45],
  PLUM: [0, 0, 8, 25, 60],
  BELL: [0, 0, 12, 40, 100],
  BAR: [0, 0, 20, 80, 250],
  SEVEN: [0, 0, 50, 200, 1000],
  WILD: [0, 0, 0, 50, 250],
  SCATTER: [0, 0, 2, 10, 50],
};

const PAYLINES = [
  [1,1,1,1,1],[0,0,0,0,0],[2,2,2,2,2],[0,1,2,1,0],[2,1,0,1,2],
  [0,0,1,2,2],[2,2,1,0,0],[1,0,0,0,1],[1,2,2,2,1],[0,1,1,1,2],
  [2,1,1,1,0],[1,0,1,2,1],[1,2,1,0,1],[0,2,0,2,0],[2,0,2,0,2],
  [0,1,0,1,0],[2,1,2,1,2],[1,1,0,0,0],[1,1,2,2,2],[0,0,0,1,2],
];

const TOTAL_W = SYMBOLS.reduce((a, s) => a + s.w, 0);

function pickSymbol() {
  let r = randomInt(0, TOTAL_W);
  for (const s of SYMBOLS) { r -= s.w; if (r < 0) return s.id; }
  return SYMBOLS[0].id;
}

function spinReels() {
  const grid = [];
  for (let reel = 0; reel < 5; reel++) {
    const col = [];
    for (let row = 0; row < 3; row++) col.push(pickSymbol());
    grid.push(col);
  }
  return grid;
}

function evaluate(grid, perLine, multiplier) {
  let lineWin = 0;
  const wins = [];
  for (const line of PAYLINES) {
    const symbols = line.map((row, reel) => grid[reel][row]);
    // base symbol = first non-wild
    let base = symbols.find((s) => s !== 'WILD');
    if (!base) base = 'WILD';
    let count = 0;
    for (const s of symbols) {
      if (s === base || s === 'WILD') count++;
      else break;
    }
    if (count >= 3) {
      const payout = perLine * (PAYOUT[base]?.[count] || 0) * multiplier;
      if (payout > 0) { lineWin += payout; wins.push({ line, symbol: base, count, payout }); }
    }
  }
  // scatter anywhere
  let scatterCount = 0;
  for (const col of grid) for (const s of col) if (s === 'SCATTER') scatterCount++;
  let scatterPayout = 0;
  if (scatterCount >= 3) scatterPayout = perLine * 20 * (PAYOUT.SCATTER[scatterCount] || 0) * multiplier; // bet total basis
  return { lineWin, wins, scatterCount, scatterPayout };
}

export function createSlots(db, wallet, auth) {
  async function spin(userId, body) {
    const free = Boolean(body.free);
    const user = await auth.userById(userId);
    if (free) {
      if ((user.slot_free_spins || 0) <= 0) throw new AppError('لا توجد دورات مجانية', 400);
    }
    const stake = free ? 0 : parseStake(body.stake);
    if (!free && stake < 1000) throw new AppError('الحد الأدنى 10 د.ج', 400);
    const perLine = free ? 0 : Math.floor(stake / 20);
    if (!free && perLine <= 0) throw new AppError('المبلغ غير صالح', 400);
    const effectiveBet = perLine * 20;

    const grid = spinReels();
    const mult = free ? 2 : 1;
    const { lineWin, wins, scatterCount, scatterPayout } = evaluate(grid, perLine, mult);
    const payout = lineWin + scatterPayout;
    const awarded = scatterCount >= 3 ? (scatterCount === 3 ? 10 : scatterCount === 4 ? 15 : 20) : 0;

    await db.tx(async () => {
      if (free) await db.run('UPDATE users SET slot_free_spins = slot_free_spins - 1 WHERE id = $1', userId);
      if (awarded) await db.run('UPDATE users SET slot_free_spins = slot_free_spins + $1 WHERE id = $2', awarded, userId);
      if (!free && effectiveBet > 0) await wallet.move(userId, -effectiveBet, 'slot_bet', `slot:${Date.now()}`);
      if (payout > 0) await wallet.move(userId, payout, 'slot_win', `slot:${Date.now()}:win`);
      await db.run(
        'INSERT INTO game_rounds (user_id, game, stake, payout, outcome, created_at) VALUES ($1,$2,$3,$4,$5,$6)',
        userId, 'slots', effectiveBet, payout, JSON.stringify({ grid, wins, scatterCount, awarded }), Date.now(),
      );
    });
    const fresh = await auth.userById(userId);
    return { grid, wins, scatterCount, awarded, payout, balance: fresh.balance, freeSpins: fresh.slot_free_spins || 0 };
  }
  return { spin };
}