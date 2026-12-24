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
  for (let h = 0; h <= 10; h++) for (let a = 0; a <= 10; a++) {
    const p = pHome[h] * pAway[a];
    if (h + a > 2.5) over += p;
    if (h > 0 && a > 0) both += p;
  }
  const result = {
    double_chance,
    draw_no_bet,
    totals: { line: 2.5, over: fairOdds(over), under: fairOdds(1 - over) },
    btts: { yes: fairOdds(both), no: fairOdds(1 - both) },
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
  };
}
