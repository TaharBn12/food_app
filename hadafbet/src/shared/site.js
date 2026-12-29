/** What an admin can change without touching the code. Shared by the server and the browser-only version. */
import { DEPOSIT_METHODS } from './deposits.js';

export const SECTIONS = ['daily', 'results', 'games', 'favorites', 'referrals', 'promo', 'support'];
export const GAME_IDS = ['rocket', 'dice', 'penalty', 'blackjack', 'phaser-slots', 'chicken-road'];

export const DEFAULT_SITE = {
  announcement: '',
  banner: { title: 'توقّع مباريات اليوم', text: 'سجّل وأودع، ومكافأة 100% على أول إيداع.' },
  topLeagues: ['UEFA Champions League', 'English Premier League', 'UEFA Europa League', 'UEFA Conference League', 'Spanish LALIGA', 'Italian Serie A', 'German Bundesliga', 'French Ligue 1'],
  hidden: [],
  disabledGames: [],
  daily: [],
  bettingOpen: true,
  support: { email: '', telegram: '' },
  depositAccounts: {},
  info: 'هدف بت موقع توقعات رياضية. الأرصدة والإيداعات بالدينار الجزائري، وأول إيداع يمنح مكافأة 100% في حساب المكافأة. للبالغين 18 سنة فأكثر.',
};

const text = (value, max) => String(value ?? '').trim().slice(0, max);
const list = (value, max, keep) => [...new Set(Array.isArray(value) ? value.map((v) => text(v, 80)) : [])].filter((v) => v && keep(v)).slice(0, max);

/** Returns a complete, safe copy of the settings; missing keys take their default. */
export function cleanSite(input = {}) {
  const d = DEFAULT_SITE;
  const s = { ...d, ...input };
  const email = text(s.support?.email, 254);
  const telegram = text(s.support?.telegram, 32).replace(/^@/, '');
  return {
    announcement: text(s.announcement, 200),
    banner: { title: text(s.banner?.title, 60) || d.banner.title, text: text(s.banner?.text, 120) },
    topLeagues: list(s.topLeagues, 12, () => true),
    hidden: list(s.hidden, SECTIONS.length, (v) => SECTIONS.includes(v)),
    disabledGames: list(s.disabledGames, GAME_IDS.length, (v) => GAME_IDS.includes(v)),
    daily: list(s.daily, 12, (v) => /^[\w-]+$/.test(v)),
    bettingOpen: s.bettingOpen !== false,
    support: { email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '', telegram: /^\w{4,32}$/.test(telegram) ? telegram : '' },
    depositAccounts: Object.fromEntries(DEPOSIT_METHODS.map((m) => [m.name, text(s.depositAccounts?.[m.name], 60)])),
    info: text(s.info, 4000),
  };
}
