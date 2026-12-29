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

export const DEFAULT_CHICKEN_ROAD_CONFIG = {
  rtp: RTP,
  lanes: LANES,
  chanceMin: CHANCE_MIN,
  chanceMax: CHANCE_MAX,
  difficulties: {
    easy: 12,
    medium: 20,
    hard: 32,
    custom: 15,
  },
};

const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

/** Returns a complete, safe copy of the Chicken Road config. */
export function cleanChickenRoadConfig(input = {}) {
  const d = DEFAULT_CHICKEN_ROAD_CONFIG;
  const rtpRaw = Number(input.rtp ?? d.rtp);
  const rtp = Number.isFinite(rtpRaw) ? clamp(rtpRaw, 0.8, 0.999) : d.rtp;
  const lanesRaw = Number(input.lanes ?? d.lanes);
  const lanes = Number.isInteger(lanesRaw) ? clamp(lanesRaw, 5, 30) : d.lanes;
  const minRaw = Number(input.chanceMin ?? d.chanceMin);
  const chanceMin = Number.isInteger(minRaw) ? clamp(minRaw, 1, 49) : d.chanceMin;
  const maxRaw = Number(input.chanceMax ?? d.chanceMax);
  const chanceMax = Number.isInteger(maxRaw) ? clamp(maxRaw, chanceMin + 1, 90) : d.chanceMax;
  const src = input.difficulties ?? d.difficulties;
  const difficulties = {};
  for (const key of ['easy', 'medium', 'hard', 'custom']) {
    const raw = Number(src?.[key] ?? d.difficulties[key]);
    difficulties[key] = Number.isInteger(raw) ? clamp(raw, chanceMin, chanceMax) : d.difficulties[key];
  }
  return { rtp, lanes, chanceMin, chanceMax, difficulties };
}

/** Multiplier after crossing `lane` lanes: rtp / (1 - p)^lane, floored to two decimals. */
export function multipliersFor(chance, lanes = LANES, rtp = RTP) {
  const q = 1 - chance / 100;
  const n = Number.isInteger(lanes) && lanes > 0 ? lanes : LANES;
  const target = Number.isFinite(rtp) ? rtp : RTP;
  return Array.from({ length: n }, (_, i) => Math.floor((target / q ** (i + 1)) * 100 + 1e-9) / 100);
}

/** Amount returned for a stake, in hundredths of a dinar. */
export const payoutFor = (stake, multiplier) => Math.floor(stake * multiplier + 1e-6);