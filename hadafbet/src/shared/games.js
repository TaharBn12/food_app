import { AppError } from '../errors.js';

/** What a winning call on the sum of two dice pays: 15, 6 and 15 of the 36 throws. */
export const DICE_PAYS = { under: 2.32, seven: 5.82, over: 2.32 };

/** Each game validates its input and returns { multiplier, outcome }. rand(n) gives a fair integer in [0, n). */
export const games = {
  dice(input, rand) {
    if (!Object.hasOwn(DICE_PAYS, input.pick)) throw new AppError('اختر توقعك لمجموع النردين');
    const dice = [rand(6) + 1, rand(6) + 1];
    const sum = dice[0] + dice[1];
    const result = sum < 7 ? 'under' : sum > 7 ? 'over' : 'seven';
    return { multiplier: result === input.pick ? DICE_PAYS[result] : 0, outcome: { pick: input.pick, dice } };
  },
  penalty(input, rand) {
    const corners = ['right', 'center', 'left'];
    if (!corners.includes(input.corner)) throw new AppError('اختر زاوية التسديد');
    const keeper = corners[rand(3)];
    return { multiplier: keeper === input.corner ? 0 : 1.45, outcome: { corner: input.corner, keeper } };
  },
};
