/** Extra football markets worked out from the match-result prices. */
const round2 = (n) => Math.round(n * 100) / 100;
const fairOdds = (p, margin = 1.05) => round2(Math.max(1.01, 1 / (Math.max(0.01, p) * margin)));
const factorial = (n) => { let total = 1; for (let i = 2; i <= n; i++) total *= i; return total; };
const poisson = (k, lambda) => Math.exp(-lambda) * lambda ** k / factorial(k);

function drawProbability(lambda) {
  let total = 0;
  for (let k = 0; k <= 15; k++) total += poisson(k, lambda) ** 2;
  return total;
}

/** Total goals that fit the draw probability. */
function goalsFromDraw(pd) {
  let lo = 0.2, hi = 8;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (drawProbability(mid) > pd) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

const homeWin = (lh, la) => {
  let total = 0;
  for (let h = 0; h <= 10; h++) for (let a = 0; a < h; a++) total += poisson(h, lh) * poisson(a, la);
  return total;
};

/** Splits the goals between the teams so their win chances match the result odds. */
function teamGoals(total, ph, pa) {
  const target = ph / (ph + pa);
  let lo = total * 0.15, hi = total * 0.85;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (homeWin(mid, total - mid) < target) lo = mid; else hi = mid;
  }
  const lh = (lo + hi) / 2;
  return [lh, total - lh];
}

const cache = new Map();

function fromH2h(h2h) {
  const key = `${h2h.home}|${h2h.draw}|${h2h.away}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const raw = { home: 1 / h2h.home, draw: 1 / h2h.draw, away: 1 / h2h.away };
  const sum = raw.home + raw.draw + raw.away;
  const ph = raw.home / sum, pd = raw.draw / sum, pa = raw.away / sum;

  const double_chance = {
    '1X': fairOdds(ph + pd),
    '12': fairOdds(ph + pa),
    'X2': fairOdds(pd + pa),
  };
  const draw_no_bet = { home: fairOdds(ph / (ph + pa)), away: fairOdds(pa / (ph + pa)) };

  const lambda = goalsFromDraw(pd);
  const [lh, la] = teamGoals(lambda, ph, pa);
  const pHome = Array.from({ length: 11 }, (_, k) => poisson(k, lh));
  const pAway = Array.from({ length: 11 }, (_, k) => poisson(k, la));
  let over = 0, both = 0;
  const scores = {};
  const ranges = { '0-1': 0, '2-3': 0, '4+': 0 };
  let odd = 0, even = 0;
  const resultBtts = { home_yes: 0, home_no: 0, draw_yes: 0, draw_no: 0, away_yes: 0, away_no: 0 };
  const margins = { home_1: 0, home_2: 0, home_3plus: 0, away_1: 0, away_2: 0, away_3plus: 0, draw: 0 };
  const exact = Array(11).fill(0);
  const homeExact = Array(7).fill(0);
  const awayExact = Array(7).fill(0);
  for (let h = 0; h <= 10; h++) for (let a = 0; a <= 10; a++) {
    const p = pHome[h] * pAway[a];
    if (h + a > 2.5) over += p;
    if (h > 0 && a > 0) both += p;
    if ((h + a) % 2 === 0) even += p; else odd += p;
    if (h + a <= 1) ranges['0-1'] += p;
    else if (h + a <= 3) ranges['2-3'] += p;
    else ranges['4+'] += p;
    if (h <= 5 && a <= 5) scores[`${h}-${a}`] = (scores[`${h}-${a}`] ?? 0) + p;
    if (h + a <= 10) exact[h + a] += p;
    if (h <= 6) homeExact[h] += p;
    if (a <= 6) awayExact[a] += p;
    const btts = h > 0 && a > 0;
    if (h > a) { const d = h - a; if (d === 1) margins.home_1 += p; else if (d === 2) margins.home_2 += p; else if (d >= 3) margins.home_3plus += p; }
    else if (a > h) { const d = a - h; if (d === 1) margins.away_1 += p; else if (d === 2) margins.away_2 += p; else if (d >= 3) margins.away_3plus += p; }
    else margins.draw += p;
    if (h > a) resultBtts[btts ? 'home_yes' : 'home_no'] += p;
    else if (a > h) resultBtts[btts ? 'away_yes' : 'away_no'] += p;
    else resultBtts[btts ? 'draw_yes' : 'draw_no'] += p;
  }
  const homeClean = pAway[0];
  const awayClean = pHome[0];
  const homeWinNil = (1 - pHome[0]) * pAway[0];
  const awayWinNil = (1 - pAway[0]) * pHome[0];
  const homeOver = pHome.slice(2).reduce((s, p) => s + p, 0);
  const awayOver = pAway.slice(2).reduce((s, p) => s + p, 0);
  const topScores = Object.entries(scores).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const correct_score = Object.fromEntries(topScores.map(([score, p]) => [score, fairOdds(p)]));
  const result = {
    double_chance,
    draw_no_bet,
    totals: { line: 2.5, over: fairOdds(over), under: fairOdds(1 - over) },
    btts: { yes: fairOdds(both), no: fairOdds(1 - both) },
    team_totals: {
      home_over: fairOdds(homeOver), home_under: fairOdds(1 - homeOver),
      away_over: fairOdds(awayOver), away_under: fairOdds(1 - awayOver),
      line: 1.5,
    },
    odd_even: { odd: fairOdds(odd), even: fairOdds(even) },
    multigoals: {
      '0-1': fairOdds(ranges['0-1']),
      '2-3': fairOdds(ranges['2-3']),
      '4+': fairOdds(ranges['4+']),
    },
    correct_score,
    clean_sheet: { home: fairOdds(homeClean), away: fairOdds(awayClean) },
    win_to_nil: { home: fairOdds(homeWinNil), away: fairOdds(awayWinNil) },
    result_btts: {
      home_yes: fairOdds(resultBtts.home_yes), home_no: fairOdds(resultBtts.home_no),
      draw_yes: fairOdds(resultBtts.draw_yes), draw_no: fairOdds(resultBtts.draw_no),
      away_yes: fairOdds(resultBtts.away_yes), away_no: fairOdds(resultBtts.away_no),
    },
    winning_margin: {
      home_1: fairOdds(margins.home_1), home_2: fairOdds(margins.home_2), home_3plus: fairOdds(margins.home_3plus),
      away_1: fairOdds(margins.away_1), away_2: fairOdds(margins.away_2), away_3plus: fairOdds(margins.away_3plus),
      draw: fairOdds(margins.draw),
    },
    exact_goals: Object.fromEntries(exact.map((p, i) => [i, fairOdds(p)])),
    home_exact_goals: Object.fromEntries(homeExact.map((p, i) => [i, fairOdds(p)])),
    away_exact_goals: Object.fromEntries(awayExact.map((p, i) => [i, fairOdds(p)])),
  };
  if (cache.size > 5000) cache.clear();
  cache.set(key, result);
  return result;
}

/** Adds computed markets to football prices when the source did not send them. */
export function deriveMarkets(markets, sport) {
  const h2h = markets?.h2h;
  if (sport !== 'football' || !h2h || ![h2h.home, h2h.draw, h2h.away].every((p) => p > 1)) return markets ?? {};
  const derived = fromH2h(h2h);
  return {
    ...derived,
    ...markets,
    double_chance: markets.double_chance ?? derived.double_chance,
    draw_no_bet: markets.draw_no_bet ?? derived.draw_no_bet,
    totals: markets.totals ?? derived.totals,
    btts: markets.btts ?? derived.btts,
    team_totals: markets.team_totals ?? derived.team_totals,
    odd_even: markets.odd_even ?? derived.odd_even,
    multigoals: markets.multigoals ?? derived.multigoals,
    correct_score: markets.correct_score ?? derived.correct_score,
    clean_sheet: markets.clean_sheet ?? derived.clean_sheet,
    win_to_nil: markets.win_to_nil ?? derived.win_to_nil,
    result_btts: markets.result_btts ?? derived.result_btts,
    winning_margin: markets.winning_margin ?? derived.winning_margin,
    exact_goals: markets.exact_goals ?? derived.exact_goals,
    home_exact_goals: markets.home_exact_goals ?? derived.home_exact_goals,
    away_exact_goals: markets.away_exact_goals ?? derived.away_exact_goals,
  };
}
