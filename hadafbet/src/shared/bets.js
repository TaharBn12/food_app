import { AppError } from '../errors.js';
import { POINT, rules } from './rules.js';

export const round2 = (n) => Math.round(n * 100) / 100;
export const combinedOdds = (selections) => round2(selections.reduce((total, s) => total * s.odds, 1));

export function parseStake(value) {
  const stake = Math.round(Number(value) * POINT);
  if (!Number.isFinite(stake) || stake < rules.minStake) throw new AppError(`أقل مبلغ للتوقع ${rules.minStake / POINT} د.ج`);
  if (stake > rules.maxStake) throw new AppError(`أعلى مبلغ للتوقع ${rules.maxStake / POINT} د.ج`);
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
  if (market === 'double_chance') {
    const actual = home > away ? 'home' : away > home ? 'away' : 'draw';
    if (selection === '1X') return win(actual === 'home' || actual === 'draw');
    if (selection === '12') return win(actual === 'home' || actual === 'away');
    if (selection === 'X2') return win(actual === 'draw' || actual === 'away');
    return 'void';
  }
  if (market === 'draw_no_bet') {
    if (home === away) return 'void';
    return win((home > away ? 'home' : 'away') === selection);
  }
  if (market === 'btts') {
    const both = home > 0 && away > 0;
    return win(both === (selection === 'yes'));
  }
  if (market === 'spread') { // line is the home team's handicap
    const margin = home + line - away;
    if (margin === 0) return 'void';
    return win(margin > 0 === (selection === 'home'));
  }
  if (market === 'totals') {
    if (home + away === line) return 'void';
    return win(home + away > line === (selection === 'over'));
  }
  if (market === 'team_totals') {
    const sideGoals = selection.startsWith('home') ? home : away;
    const over = selection.endsWith('over');
    if (sideGoals === line) return 'void';
    return win(sideGoals > line === over);
  }
  if (market === 'odd_even') {
    const total = home + away;
    const isOdd = total % 2 !== 0;
    return win(isOdd === (selection === 'odd'));
  }
  if (market === 'multigoals') {
    const total = home + away;
    if (selection === '0-1') return win(total <= 1);
    if (selection === '2-3') return win(total === 2 || total === 3);
    if (selection === '4+') return win(total >= 4);
    return 'void';
  }
  if (market === 'correct_score') {
    return win(`${home}-${away}` === selection);
  }
  if (market === 'clean_sheet') {
    return win(selection === 'home' ? away === 0 : home === 0);
  }
  if (market === 'win_to_nil') {
    return win(selection === 'home' ? (home > away && away === 0) : (away > home && home === 0));
  }
  if (market === 'result_btts') {
    const result = home > away ? 'home' : home < away ? 'away' : 'draw';
    const bttsYes = home > 0 && away > 0;
    const expected = `${result}_${bttsYes ? 'yes' : 'no'}`;
    return win(selection === expected);
  }
  if (market === 'winning_margin') {
    const diff = home - away;
    if (selection === 'draw') return win(diff === 0);
    if (selection.startsWith('home_')) {
      if (selection === 'home_1') return win(diff === 1);
      if (selection === 'home_2') return win(diff === 2);
      if (selection === 'home_3plus') return win(diff >= 3);
    }
    if (selection.startsWith('away_')) {
      const ad = -diff;
      if (selection === 'away_1') return win(ad === 1);
      if (selection === 'away_2') return win(ad === 2);
      if (selection === 'away_3plus') return win(ad >= 3);
    }
    return 'void';
  }
  if (market === 'exact_goals') return win(home + away === Number(selection));
  if (market === 'home_exact_goals') return win(home === Number(selection));
  if (market === 'away_exact_goals') return win(away === Number(selection));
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
