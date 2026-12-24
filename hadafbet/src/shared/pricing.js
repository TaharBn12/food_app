/**
 * Prices for matches nobody publishes a price for, worked out from the two sides'
 * records (or tennis ranking). The site plays with points only, so these are a fair
 * guess and not a bookmaker's price. Shared by server and browser.
 */
const MARGIN = 1.07;
const HOME_EDGE = 0.25;
const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
const price = (p) => Math.round(clamp(1 / (p * MARGIN), 1.04, 15) * 100) / 100;

/** Share of the points a side has taken, pulled towards one half when it has played little. */
export function strength(sport, competitor) {
  const text = competitor?.records?.[0]?.summary ?? competitor?.form ?? '';
  let won = 0, level = 0, played = 0;
  if (/^[WLD]+$/.test(text)) { // "LWDWW": the latest results
    for (const r of text) { if (r === 'W') won++; if (r === 'D') level++; }
    played = text.length;
  } else {
    const n = text.split('-').map(Number);
    if (n.length >= 2 && n.every(Number.isFinite)) {
      played = n.reduce((a, b) => a + b, 0);
      won = n[0];
      // Football writes won-drawn-lost, the NFL won-lost-tied, hockey won-lost-overtime.
      if (n.length === 3) level = sport === 'football' ? n[1] : n[2];
    }
  }
  return (won + level / 2 + 2) / (played + 4);
}

export function computedPrices(sport, home, away, neutral) {
  let p; // chance of the home side, draws aside
  if (sport === 'tennis') {
    const rank = (c) => (c.curatedRank?.current > 0 && c.curatedRank.current < 500 ? c.curatedRank.current : 200) ** 0.7;
    p = rank(away) / (rank(home) + rank(away));
  } else {
    const logit = (s) => Math.log(s / (1 - s));
    const edge = neutral || sport === 'mma' ? 0 : HOME_EDGE;
    p = 1 / (1 + Math.exp(-(1.2 * (logit(strength(sport, home)) - logit(strength(sport, away))) + edge)));
  }
  p = clamp(p, 0.08, 0.92);
  if (sport !== 'football') return { home: price(p), away: price(1 - p) };
  const draw = 0.28 * (1 - Math.abs(p - 0.5));
  return { home: price(p * (1 - draw)), draw: price(draw), away: price((1 - p) * (1 - draw)) };
}
