export const state = {
  user: null,
  matches: new Map(),
  provider: { simulated: false },
  rules: {},
  sport: null, // sidebar filters
  league: null,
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

const passes = (m) => (!state.sport || m.sport === state.sport) && (!state.league || m.league === state.league);
export const byStatus = (status, { filter = true } = {}) =>
  [...state.matches.values()].filter((m) => m.status === status && (!filter || passes(m))).sort((a, b) => a.startsAt - b.startsAt);
