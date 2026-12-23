const env = process.env;
const num = (key, fallback) => {
  if (env[key] === undefined || env[key] === '') return fallback;
  const value = Number(env[key]);
  if (!Number.isFinite(value) || value < 0) throw new Error(`Invalid number for ${key}: ${env[key]}`);
  return value;
};

export const config = {
  port: num('PORT', 3000),
  dbPath: env.DB_PATH || './data/hadafbet.db',
  provider: env.PROVIDER || 'simulator',
  simSecondsPerMinute: Math.max(0.1, num('SIM_SECONDS_PER_MINUTE', 4)),
  oddsApi: {
    key: env.ODDS_API_KEY || '',
    sports: (env.ODDS_SPORTS || 'soccer_epl').split(',').map((s) => s.trim()).filter(Boolean),
    region: env.ODDS_REGION || 'eu',
    pollSeconds: Math.max(30, num('ODDS_POLL_SECONDS', 600)),
  },
  liveOddsMaxAge: num('LIVE_ODDS_MAX_AGE_SECONDS', 60) * 1000,
  cookieCrossSite: env.COOKIE_CROSS_SITE === '1',
  cookieSecure: env.COOKIE_SECURE === '1' || env.COOKIE_CROSS_SITE === '1',
  // Header set by the hosting edge with the visitor's address (Render: cf-connecting-ip).
  clientIpHeader: (env.CLIENT_IP_HEADER || '').toLowerCase(),
  // Sites on other origins allowed to use the API, e.g. https://name.github.io
  allowedOrigins: (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean),
  trustProxyHops: num('TRUST_PROXY_HOPS', 0),
};

// All amounts are integers in hundredths of a point.
export const POINT = 100;
export const rules = {
  welcomeBonus: 10_000 * POINT,
  refillBelow: 100 * POINT,
  refillTo: 1_000 * POINT,
  minStake: 10 * POINT,
  maxStake: 50_000 * POINT,
  maxPayout: 1_000_000 * POINT,
  maxSelections: 12,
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
