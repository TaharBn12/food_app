// All amounts are integers in hundredths of a dinar (DZD).
export const POINT = 100;
export const rules = {
  welcomeBonus: 0,
  minStake: 10 * POINT,
  maxStake: 50_000 * POINT,
  maxPayout: 1_000_000 * POINT,
  maxSelections: 12,
};

/** Rules of the separate bonus account. */
export const bonusRules = {
  firstDepositRate: 100, // percent of the first approved deposit
  legs: 3,
  minOdds: 1.4,
  markets: ['h2h', 'double_chance'],
};

export const withdrawalRules = {
  min: 500 * POINT,
  max: 100_000 * POINT,
  maxPending: 3,
};

export const referralRules = {
  inviteeBonus: 500 * POINT,
  referrerBonus: 500 * POINT,
  qualifyWager: 1_000 * POINT,
  minClaim: 50 * POINT,
  // Rates are basis points of the settled stake (100 = 1%).
  level2: 50,
  level3: 25,
  tiers: [
    { key: 'bronze', name: 'برونزي', from: 0, rate: 100, reward: 0 },
    { key: 'silver', name: 'فضي', from: 5, rate: 125, reward: 2_500 * POINT },
    { key: 'gold', name: 'ذهبي', from: 15, rate: 150, reward: 10_000 * POINT },
    { key: 'diamond', name: 'ماسي', from: 40, rate: 200, reward: 50_000 * POINT },
  ],
  // More signups than this from one IP to one referrer in 24h are held for review.
  maxSignupsPerIp: 3,
};
