export const state = {
  user: null,
  matches: new Map(),
  provider: {},
  rules: {},
  site: null,
};

/** Used until the server answers, or when it runs an older version. */
export const SITE_DEFAULTS = {
  announcement: '', banner: { title: 'توقّع مباريات اليوم', text: 'سجّل وأودع، ومكافأة 100% على أول إيداع.' }, topLeagues: [], hidden: [], disabledGames: [], daily: [],
  bettingOpen: true, support: { email: '', telegram: '' }, depositAccounts: {}, info: '',
};
state.site = SITE_DEFAULTS;
export const shows = (section) => !state.site.hidden.includes(section);

export const SPORTS = {
  football: 'كرة القدم', tennis: 'التنس', basketball: 'كرة السلة', hockey: 'هوكي الجليد', volleyball: 'الكرة الطائرة', baseball: 'البيسبول',
  handball: 'كرة اليد', american_football: 'كرة القدم الأمريكية', australian_football: 'كرة القدم الأسترالية', rugby: 'الرغبي', rugby_league: 'رغبي الدوري',
  mma: 'الفنون القتالية المختلطة', lacrosse: 'اللاكروس', field_hockey: 'هوكي الميدان', water_polo: 'كرة الماء', other: 'رياضات أخرى',
};
/** The order of the sports list. */
export const SPORT_ORDER = Object.keys(SPORTS);

/** Shown first and in this order; every other competition keeps its original name. */
const LEAGUES = {
  'FIFA World Cup': 'كأس العالم', 'UEFA Champions League': 'دوري أبطال أوروبا', 'English Premier League': 'الدوري الإنجليزي الممتاز',
  'Spanish LALIGA': 'الدوري الإسباني', 'Spanish La Liga': 'الدوري الإسباني', 'Italian Serie A': 'الدوري الإيطالي', 'German Bundesliga': 'الدوري الألماني',
  'French Ligue 1': 'الدوري الفرنسي', 'Africa Cup of Nations': 'كأس أمم أفريقيا', 'Algerian Ligue 1': 'الدوري الجزائري', 'UEFA Europa League': 'الدوري الأوروبي',
  'UEFA Conference League': 'دوري المؤتمر الأوروبي', 'CAF Champions League': 'دوري أبطال أفريقيا', 'Saudi Pro League': 'الدوري السعودي', NBA: 'NBA',
  'Portuguese Primeira Liga': 'الدوري البرتغالي', 'Dutch Eredivisie': 'الدوري الهولندي', 'Turkish Super Lig': 'الدوري التركي', 'Belgian Pro League': 'الدوري البلجيكي',
  'Scottish Premiership': 'الدوري الاسكتلندي', 'Greek Super League': 'الدوري اليوناني', 'EFL Championship': 'دوري البطولة الإنجليزية',
  'English FA Cup': 'كأس الاتحاد الإنجليزي', 'English Carabao Cup': 'كأس الرابطة الإنجليزية', 'Spanish Copa del Rey': 'كأس ملك إسبانيا', 'Coppa Italia': 'كأس إيطاليا',
  'French Coupe de France': 'كأس فرنسا', 'National Hockey League': 'دوري الهوكي NHL', 'National Football League': 'دوري NFL', 'Major League Baseball': 'دوري البيسبول MLB', 'EFL League One': 'الدرجة الأولى الإنجليزية', 'EFL League Two': 'الدرجة الثانية الإنجليزية',
};
const ORDER = Object.keys(LEAGUES);
export const leagueName = (league) => LEAGUES[league] ?? (league === 'Club Friendly' ? 'مباريات ودية' : league);
/** The admin's competitions come first, in the admin's order. */
export const leagueRank = (league) => {
  const chosen = state.site.topLeagues.indexOf(league);
  if (chosen >= 0) return chosen;
  const i = ORDER.indexOf(league);
  return i < 0 ? (league === 'Club Friendly' ? 999 : 500) : 100 + i;
};

export const MARKETS = {
  h2h: { name: 'نتيجة المباراة', options: ['home', 'draw', 'away'] },
  double_chance: { name: 'فرصة مزدوجة', options: ['1X', '12', 'X2'] },
  draw_no_bet: { name: 'تعادل لا يُحسب', options: ['home', 'away'] },
  btts: { name: 'كلا الفريقين يسجل', options: ['yes', 'no'] },
  totals: { name: 'مجموع الأهداف', options: ['over', 'under'] },
  spread: { name: 'هانديكاب', options: ['home', 'away'] },
  team_totals: { name: 'مجموع أهداف فريق', options: ['home_over', 'home_under', 'away_over', 'away_under'] },
  odd_even: { name: 'زوجي/فردي', options: ['odd', 'even'] },
  multigoals: { name: 'نطاق أهداف', options: ['0-1', '2-3', '4+'] },
  correct_score: { name: 'النتيجة الصحيحة', options: [] },
  clean_sheet: { name: 'شباك نظيفة', options: ['home', 'away'] },
  win_to_nil: { name: 'فوز دون استقبال', options: ['home', 'away'] },
  result_btts: { name: 'النتيجة + كلاهما يسجل', options: ['home_yes', 'home_no', 'draw_yes', 'draw_no', 'away_yes', 'away_no'] },
  winning_margin: { name: 'فارق الأهداف', options: ['home_1', 'home_2', 'home_3plus', 'away_1', 'away_2', 'away_3plus', 'draw'] },
  exact_goals: { name: 'مجموع أهداف exact', options: [] },
  home_exact_goals: { name: 'أهداف المضيف exact', options: [] },
  away_exact_goals: { name: 'أهداف الضيف exact', options: [] },
};
export const marketName = (market, sport) =>
  market === 'totals' && sport !== 'football' && sport !== 'handball' ? 'مجموع النقاط' : MARKETS[market]?.name ?? market;

export const signed = (n) => (n > 0 ? `+${n}` : `${n}`);

export function selectionName(market, selection, line, match) {
  return {
    h2h: { home: `فوز ${match.home}`, draw: 'تعادل', away: `فوز ${match.away}` },
    double_chance: { '1X': `${match.home} أو تعادل (1X)`, '12': 'فوز أحد الفريقين (12)', X2: `تعادل أو ${match.away} (X2)` },
    draw_no_bet: { home: `فوز ${match.home} (تعادل لا يُحسب)`, away: `فوز ${match.away} (تعادل لا يُحسب)` },
    btts: { yes: 'نعم — الفريقان يسجلان', no: 'لا — فريق واحد على الأقل لا يسجل' },
    totals: { over: `أكثر من ${line}`, under: `أقل من ${line}` },
    spread: { home: `${match.home} (\u2066${signed(line)}\u2069)`, away: `${match.away} (\u2066${signed(-line)}\u2069)` },
    team_totals: { home_over: `${match.home} أكثر من ${line}`, home_under: `${match.home} أقل من ${line}`, away_over: `${match.away} أكثر من ${line}`, away_under: `${match.away} أقل من ${line}` },
    odd_even: { odd: 'مجموع أهداف فردي', even: 'مجموع أهداف زوجي' },
    multigoals: { '0-1': '0-1 أهداف', '2-3': '2-3 أهداف', '4+': '4 أهداف أو أكثر' },
    clean_sheet: { home: `${match.home} شباك نظيفة`, away: `${match.away} شباك نظيفة` },
    win_to_nil: { home: `${match.home} يفوز دون استقبال`, away: `${match.away} يفوز دون استقبال` },
    result_btts: { home_yes: `${match.home} ونعم`, home_no: `${match.home} ولا`, draw_yes: 'تعادل ونعم', draw_no: 'تعادل ولا', away_yes: `${match.away} ونعم`, away_no: `${match.away} ولا` },
    winning_margin: { home_1: `${match.home} بفارق 1`, home_2: `${match.home} بفارق 2`, home_3plus: `${match.home} بفارق 3+`, away_1: `${match.away} بفارق 1`, away_2: `${match.away} بفارق 2`, away_3plus: `${match.away} بفارق 3+`, draw: 'تعادل' },
  }[market]?.[selection] ?? selection;
}

/** Matches with a status, soonest first, optionally of one sport or league. */
export const byStatus = (status, { sport, league } = {}) => [...state.matches.values()]
  .filter((m) => m.status === status && (!sport || m.sport === sport) && (!league || m.league === league))
  .sort((a, b) => a.startsAt - b.startsAt);
