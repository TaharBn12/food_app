import { AppError } from '../errors.js';
import { POINT, rules } from './rules.js';

export const round2 = (n) => Math.round(n * 100) / 100;
export const combinedOdds = (selections) => round2(selections.reduce((total, s) => total * s.odds, 1));

export function parseStake(value) {
  const stake = Math.round(Number(value) * POINT);
  if (!Number.isFinite(stake) || stake < rules.minStake) throw new AppError(`أقل مبلغ للتوقع ${rules.minStake / POINT} نقاط`);
  if (stake > rules.maxStake) throw new AppError(`أعلى مبلغ للتوقع ${rules.maxStake / POINT} نقطة`);
  return stake;
}

/** Decides a selection from the final score. Two-way ties and pushes are void. */
export function gradeSelection({ market, selection, line }, home, away) {
  const win = (condition) => (condition ? 'won' : 'lost');
  if (market === 'h2h') {
    const actual = home > away ? 'home' : away > home ? 'away' : 'draw';
    if (actual === 'draw' && line === 2) return 'void'; // two-way market: no draw on offer
    return win(actual === selection);
  }
  if (market === 'dc') {
    return win({ '1X': home >= away, 12: home !== away, X2: away >= home }[selection]);
  }
  if (market === 'btts') return win((home > 0 && away > 0) === (selection === 'yes'));
  if (market === 'totals') {
    if (home + away === line) return 'void';
    return win(home + away > line === (selection === 'over'));
  }
  return 'void';
}

/** Outcome of a bet once its legs are graded, or null while it is still open. Void legs drop out of the price. */
export function settlement(bet, legs) {
  if (legs.some((l) => l.result === 'lost')) return { status: 'lost', payout: 0 };
  if (legs.some((l) => l.result === 'open')) return null;
  const won = legs.filter((l) => l.result === 'won');
  if (!won.length) return { status: 'void', payout: bet.stake };
  const odds = won.length === legs.length ? bet.odds : combinedOdds(won);
  return { status: 'won', payout: Math.min(rules.maxPayout, Math.floor(bet.stake * odds + 1e-6)) };
}
