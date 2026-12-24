const env = process.env;
const num = (key, fallback) => {
  if (env[key] === undefined || env[key] === '') return fallback;
  const value = Number(env[key]);
  if (!Number.isFinite(value) || value < 0) throw new Error(`Invalid number for ${key}: ${env[key]}`);
  return value;
};

export const config = {
  port: num('PORT', 3000),
  // Without DATABASE_URL a local folder is used; it needs the development packages.
  database: env.DATABASE_URL || './data/pg',
  provider: env.PROVIDER || 'espn',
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
  // Usernames allowed into admin.html.
  admins: (env.ADMIN_USERNAMES || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
  // Supabase Storage keeps deposit receipts out of the database; without it they stay in the database.
  receipts: {
    url: (env.SUPABASE_URL || '').trim().replace(/\/$/, ''),
    key: (env.SUPABASE_SERVICE_KEY || env.SUPABASE_SERVICE_ROLE_KEY || '').trim(),
    bucket: (env.SUPABASE_RECEIPTS_BUCKET || 'receipts').trim(),
  },
  mail: {
    key: (env.BREVO_API_KEY || '').trim(),
    from: (env.MAIL_FROM || '').trim(),
    // Address in emailed links. Render sets RENDER_EXTERNAL_URL itself.
    siteUrl: (env.SITE_URL || env.RENDER_EXTERNAL_URL || `http://localhost:${num('PORT', 3000)}`).trim().replace(/\/$/, ''),
  },
  trustProxyHops: num('TRUST_PROXY_HOPS', 0),
};

export { POINT, bonusRules, referralRules, rules, withdrawalRules } from './shared/rules.js';
