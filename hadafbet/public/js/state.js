export const state = {
  user: null,
  matches: new Map(),
  provider: { simulated: false },
  rules: {},
};

export const SPORTS = { football: 'كرة القدم', basketball: 'كرة السلة', handball: 'كرة اليد', other: 'رياضات أخرى' };

export const MARKETS = {
  h2h: { name: 'نتيجة المباراة', options: ['home', 'draw', 'away'] },
  dc: { name: 'فرصة مزدوجة', options: ['1X', '12', 'X2'] },
  totals: { name: 'مجموع الأهداف', options: ['over', 'under'] },
  btts: { name: 'كلا الفريقين يسجل', options: ['yes', 'no'] },
};
export const marketName = (market, sport) =>
  market === 'totals' && sport !== 'football' && sport !== 'handball' ? 'مجموع النقاط' : MARKETS[market]?.name ?? market;

export function selectionName(market, selection, line, match) {
  return {
    h2h: { home: `فوز ${match.home}`, draw: 'تعادل', away: `فوز ${match.away}` },
    dc: { '1X': `${match.home} أو تعادل`, 12: `${match.home} أو ${match.away}`, X2: `${match.away} أو تعادل` },
    totals: { over: `أكثر من ${line}`, under: `أقل من ${line}` },
    btts: { yes: 'نعم', no: 'لا' },
  }[market]?.[selection] ?? selection;
}

/** Matches with a status, soonest first, optionally of one sport or league. */
export const byStatus = (status, { sport, league } = {}) => [...state.matches.values()]
  .filter((m) => m.status === status && (!sport || m.sport === sport) && (!league || m.league === league))
  .sort((a, b) => a.startsAt - b.startsAt);
