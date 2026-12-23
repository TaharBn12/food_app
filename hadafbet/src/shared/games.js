import { AppError } from '../errors.js';

const RETURN = 0.97; // average share of the stake paid back

/** Each game validates its input and returns { multiplier, outcome }. rand(n) gives a fair integer in [0, n). */
export const games = {
  rocket(input, rand) {
    const target = Math.round(Number(input.target) * 100) / 100;
    if (!(target >= 1.1 && target <= 100)) throw new AppError('اختر مضاعفًا بين 1.10 و 100');
    // P(crash >= t) = RETURN / t
    const u = (rand(1_000_000) + 1) / 1_000_000;
    const crash = Math.max(1, Math.floor((RETURN / u) * 100) / 100);
    const won = crash >= target;
    return { multiplier: won ? target : 0, outcome: { target, crash: Math.min(crash, 1000) } };
  },
  dice(input, rand) {
    const chance = Number(input.chance);
    if (!Number.isInteger(chance) || chance < 5 || chance > 90) throw new AppError('اختر نسبة بين 5 و 90');
    const roll = rand(100) + 1;
    return { multiplier: roll <= chance ? Math.floor((RETURN * 10_000) / chance) / 100 : 0, outcome: { chance, roll } };
  },
  penalty(input, rand) {
    const corners = ['right', 'center', 'left'];
    if (!corners.includes(input.corner)) throw new AppError('اختر زاوية التسديد');
    const keeper = corners[rand(3)];
    return { multiplier: keeper === input.corner ? 0 : 1.45, outcome: { corner: input.corner, keeper } };
  },
};
