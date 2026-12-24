import { randomInt } from 'node:crypto';
import { AppError } from '../errors.js';
import { parseStake } from '../shared/bets.js';

const SYMBOLS = [
  { id: 'CHERRY', w: 14 }, { id: 'LEMON', w: 14 }, { id: 'ORANGE', w: 11 },
  { id: 'PLUM', w: 9 }, { id: 'BELL', w: 7 }, { id: 'BAR', w: 5 },
  { id: 'SEVEN', w: 3 }, { id: 'WILD', w: 4 }, { id: 'SCATTER', w: 2 },
];

const PAYOUT = {
  CHERRY: [0, 0, 5, 15, 40, 100], LEMON: [0, 0, 4, 12, 30, 80], ORANGE: [0, 0, 6, 18, 45, 120],
  PLUM: [0, 0, 8, 25, 60, 160], BELL: [0, 0, 12, 40, 100, 260], BAR: [0, 0, 20, 80, 250, 700],
  SEVEN: [0, 0, 50, 200, 1000, 3000], WILD: [0, 0, 0, 50, 250, 800], SCATTER: [0, 0, 2, 10, 50, 150],
};

const PAYLINES = [
  [1,1,1,1,1],[0,0,0,0,0],[2,2,2,2,2],[0,1,2,1,0],[2,1,0,1,2],
  [0,0,1,2,2],[2,2,1,0,0],[1,0,0,0,1],[1,2,2,2,1],[0,1,1,1,2],
  [2,1,1,1,0],[1,0,1,2,1],[1,2,1,0,1],[0,2,0,2,0],[2,0,2,0,2],
  [0,1,0,1,0],[2,1,2,1,2],[1,1,0,0,0],[1,1,2,2,2],[0,0,0,1,2],
];

const TOTAL_W = SYMBOLS.reduce((a, s) => a + s.w, 0);

// ---- house-edge / engagement tuning ----
const TARGET_RTP = 0.90;          // long-term return to player
const RTP_MARGIN = 0.06;         // how far above target before we intervene
const MAX_ATTEMPTS = 4;          // rejection-sampling attempts to lower payout
const MAX_MULTIPLIER = 25;       // cap win as multiple of stake
const ABSOLUTE_CAP = 1_000_000;  // hundredths DZD hard cap per spin (10,000 DZD)
const RESCUE_AFTER_LOSSES = 5;    // consecutive losses before a rescue free spin
const MIN_STAKE = 1000;          // hundredths (10 DZD)
const SESSION_GAP_MS = 30 * 60 * 1000;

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
  let scatterCount = 0;
  for (const col of grid) for (const s of col) if (s === 'SCATTER') scatterCount++;
  let scatterPayout = 0;
  if (scatterCount >= 3) {
    const idx = Math.min(scatterCount, 5);
    scatterPayout = perLine * (PAYOUT.SCATTER[idx] || 0) * multiplier;
  }
  const awarded = scatterCount >= 3 ? (scatterCount === 3 ? 10 : scatterCount === 4 ? 15 : 20) : 0;
  // near-miss: 2 matching on a payline then a different third
  let nearMiss = false;
  for (const line of PAYLINES) {
    const symbols = line.map((row, reel) => grid[reel][row]);
    let base = symbols.find((s) => s !== 'WILD');
    if (!base) base = 'WILD';
    let count = 0;
    for (const s of symbols) { if (s === base || s === 'WILD') count++; else break; }
    if (count === 2) { nearMiss = true; break; }
  }
  return { lineWin, wins, scatterCount, scatterPayout, awarded, nearMiss };
}

export function createSlots(db, wallet, auth) {
  async function getStats(userId) {
    let row = await db.get('SELECT * FROM slot_player_stats WHERE user_id = $1', userId);
    if (!row) {
      await db.run('INSERT INTO slot_player_stats (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING', userId);
      row = await db.get('SELECT * FROM slot_player_stats WHERE user_id = $1', userId);
    }
    return row;
  }

  async function recentRtp(userId) {
    const rows = await db.all(
      'SELECT stake, payout FROM game_rounds WHERE user_id = $1 AND game = $2 ORDER BY id DESC LIMIT 50',
      userId, 'slots',
    );
    let wagered = 0, won = 0;
    for (const r of rows) { wagered += Number(r.stake) || 0; won += Number(r.payout) || 0; }
    if (wagered <= 0) return 0;
    return won / wagered;
  }

  async function spin(userId, body) {
    const free = Boolean(body.free);
    const user = await auth.userById(userId);
    if (free) {
      if ((user.slot_free_spins || 0) <= 0) throw new AppError('لا توجد دورات مجانية', 400);
    }
    const stake = free ? 0 : parseStake(body.stake);
    if (!free && stake < MIN_STAKE) throw new AppError('الحد الأدنى 10 د.ج', 400);
    const perLine = free ? 0 : Math.floor(stake / 20);
    if (!free && perLine <= 0) throw new AppError('المبلغ غير صالح', 400);
    const effectiveBet = perLine * 20;

    const stats = await getStats(userId);
    const now = Date.now();
    // session handling
    let sessionStart = stats.session_start;
    if (!sessionStart || now - (stats.last_played_at || 0) > SESSION_GAP_MS) {
      sessionStart = now;
    }

    // house-edge: generate outcome, possibly re-spin to keep RTP near target
    const rtp = await recentRtp(userId);
    let grid, result, payout;
    let attempts = 0;
    let best = null; // {grid, result, payout}
    do {
      grid = spinReels();
      const mult = free ? 2 : 1;
      result = evaluate(grid, perLine, mult);
      payout = result.lineWin + result.scatterPayout;
      // cap payout
      const cap = Math.min(effectiveBet * MAX_MULTIPLIER, ABSOLUTE_CAP);
      if (payout > cap) {
        // scale down by removing extra line wins: simple truncate
        payout = cap;
      }
      if (!best || payout < best.payout) best = { grid, result, payout };
      attempts++;
      const overTarget = !free && rtp > TARGET_RTP + RTP_MARGIN && payout > 0;
      if (!overTarget) break;
    } while (attempts < MAX_ATTEMPTS);
    grid = best.grid; result = best.result; payout = best.payout;

    const awarded = result.awarded;
    const nearMiss = result.nearMiss;
    const bigWin = !free && payout >= effectiveBet * 5 && effectiveBet > 0;

    // transactional update
    await db.tx(async () => {
      if (free) await db.run('UPDATE users SET slot_free_spins = slot_free_spins - 1 WHERE id = $1', userId);
      if (awarded) await db.run('UPDATE users SET slot_free_spins = slot_free_spins + $1 WHERE id = $2', awarded, userId);
      if (!free && effectiveBet > 0) await wallet.move(userId, -effectiveBet, 'slot_bet', `slot:${Date.now()}`);
      if (payout > 0) await wallet.move(userId, payout, 'slot_win', `slot:${Date.now()}:win`);
      await db.run(
        'INSERT INTO game_rounds (user_id, game, stake, payout, outcome, created_at) VALUES ($1,$2,$3,$4,$5,$6)',
        userId, 'slots', effectiveBet, payout, JSON.stringify({
          grid, wins: result.wins, scatterCount: result.scatterCount, awarded, nearMiss, bigWin,
        }), Date.now(),
      );
      // update stats
      const newStreak = payout > 0 ? (stats.current_streak >= 0 ? stats.current_streak + 1 : 1) : (stats.current_streak <= 0 ? stats.current_streak - 1 : -1);
      let rescueGranted = 0;
      if (!free && newStreak === -RESCUE_AFTER_LOSSES) {
        await db.run('UPDATE users SET slot_free_spins = slot_free_spins + 1 WHERE id = $1', userId);
        rescueGranted = 1;
      }
      const bestWinStreak = Math.max(stats.best_win_streak || 0, newStreak > 0 ? newStreak : 0);
      const bestLossStreak = Math.max(stats.best_loss_streak || 0, newStreak < 0 ? -newStreak : 0);
      const sessSpins = (sessionStart === stats.session_start ? (stats.session_spins || 0) : 0) + 1;
      const sessWagered = (sessionStart === stats.session_start ? (stats.session_wagered || 0) : 0) + effectiveBet;
      const sessWon = (sessionStart === stats.session_start ? (stats.session_won || 0) : 0) + payout;
      await db.run(
        `UPDATE slot_player_stats SET
          total_spins = total_spins + 1,
          total_wagered = total_wagered + $2,
          total_won = total_won + $3,
          max_win = GREATEST(max_win, $3),
          current_streak = $4,
          best_win_streak = $5,
          best_loss_streak = $6,
          rescue_spins_granted = rescue_spins_granted + $7,
          last_played_at = $8,
          session_start = $9,
          session_spins = $10,
          session_wagered = $11,
          session_won = $12
        WHERE user_id = $1`,
        userId, effectiveBet, payout, newStreak, bestWinStreak, bestLossStreak, rescueGranted, now,
        sessionStart, sessSpins, sessWagered, sessWon,
      );
    });

    const fresh = await auth.userById(userId);
    const freshStats = await getStats(userId);
    // bet suggestion: ~2% of balance, clamped
    const bal = fresh.balance || 0;
    let suggestion = Math.round((bal * 0.02) / 100) * 100;
    if (suggestion < MIN_STAKE) suggestion = MIN_STAKE;
    if (suggestion > bal * 0.1) suggestion = Math.max(MIN_STAKE, Math.floor(bal * 0.05));
    const sessionNet = (freshStats.session_won || 0) - (freshStats.session_wagered || 0);

    return {
      grid, wins: result.wins, scatterCount: result.scatterCount, awarded,
      payout, balance: fresh.balance, freeSpins: fresh.slot_free_spins || 0,
      nearMiss, bigWin, streak: freshStats.current_streak || 0,
      rescue: rescueGrantedCheck(freshStats, stats),
      session: {
        spins: freshStats.session_spins || 0,
        wagered: freshStats.session_wagered || 0,
        won: freshStats.session_won || 0,
        net: sessionNet,
      },
      stats: {
        totalSpins: freshStats.total_spins || 0,
        totalWagered: freshStats.total_wagered || 0,
        totalWon: freshStats.total_won || 0,
        maxWin: freshStats.max_win || 0,
      },
      suggestion,
    };
  }

  async function profile(userId) {
    const user = await auth.userById(userId);
    const s = await getStats(userId);
    return {
      freeSpins: user.slot_free_spins || 0,
      streak: s.current_streak || 0,
      stats: {
        totalSpins: s.total_spins || 0,
        totalWagered: s.total_wagered || 0,
        totalWon: s.total_won || 0,
        maxWin: s.max_win || 0,
      },
      session: {
        spins: s.session_spins || 0,
        wagered: s.session_wagered || 0,
        won: s.session_won || 0,
        net: (s.session_won || 0) - (s.session_wagered || 0),
      },
    };
  }

  function rescueGrantedCheck(fresh, prev) {
    return (fresh.rescue_spins_granted || 0) > (prev.rescue_spins_granted || 0);
  }

  return { spin, profile };
}
