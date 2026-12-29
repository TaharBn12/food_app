/** Rules of Chicken Road, shared by the server and the page. */
export const RTP = 0.98;
export const LANES = 15;
export const CHANCE_MIN = 5;
export const CHANCE_MAX = 50;

/** Collision chance per lane, in percent. */
export const DIFFICULTIES = {
  easy: { name: 'سهل', chance: 12 },
  medium: { name: 'متوسط', chance: 20 },
  hard: { name: 'صعب', chance: 32 },
  custom: { name: 'احترافي', chance: 15 },
};

/** Multiplier after crossing `lane` lanes: RTP / (1 - p)^lane, floored to two decimals. */
export function multipliersFor(chance, lanes = LANES) {
  const q = 1 - chance / 100;
  return Array.from({ length: lanes }, (_, i) => Math.floor((RTP / q ** (i + 1)) * 100 + 1e-9) / 100);
}

/** Amount returned for a stake, in hundredths of a dinar. */
export const payoutFor = (stake, multiplier) => Math.floor(stake * multiplier + 1e-6);
