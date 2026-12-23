/** Choices kept in this browser: how prices are shown, the colours and the quick stakes. */
const read = () => { try { return JSON.parse(localStorage.getItem('hb_prefs')) ?? {}; } catch { return {}; } };
const saved = read();

export const prefs = {
  odds: ['decimal', 'fraction', 'american'].includes(saved.odds) ? saved.odds : 'decimal',
  dark: saved.dark === true,
  stakes: Array.isArray(saved.stakes) && saved.stakes.length === 3 && saved.stakes.every((n) => n >= 10) ? saved.stakes : [50, 100, 500],
};
const apply = () => { document.documentElement.dataset.theme = prefs.dark ? 'dark' : 'light'; };
apply();

export function savePrefs(change) {
  Object.assign(prefs, change);
  apply();
  try { localStorage.setItem('hb_prefs', JSON.stringify(prefs)); } catch { /* storage unavailable */ }
}

const gcd = (a, b) => (b ? gcd(b, a % b) : a);
export function formatOdds(value) {
  if (prefs.odds === 'american') return value >= 2 ? `+${Math.round((value - 1) * 100)}` : `-${Math.round(100 / (value - 1))}`;
  if (prefs.odds === 'fraction') {
    const n = Math.round((value - 1) * 100), d = gcd(n, 100);
    return `${n / d}/${100 / d}`;
  }
  return value.toFixed(2);
}
