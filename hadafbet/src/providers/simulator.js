/**
 * Simulated feed: invents fixtures, plays them in accelerated time and
 * re-prices every market from the current score. No external calls.
 */
const MIN = 60_000;
const HOUR = 60 * MIN;
const MARGIN = 1.06;

const TARGET_LIVE = 10;
const TARGET_UPCOMING = 24;

// Numbers are relative team strength.
const LEAGUES = [
  { sport: 'football', name: 'الجزائر · الرابطة المحترفة الأولى', teams: { 'وفاق سطيف': 1.1, 'مولودية الجزائر': 1.2, 'شبيبة القبائل': 1.1, 'اتحاد العاصمة': 1.15, 'شباب بلوزداد': 1.2, 'شباب قسنطينة': 1.05, 'مولودية وهران': 0.95, 'جمعية الشلف': 0.9, 'نادي بارادو': 0.95 } },
  { sport: 'football', name: 'إنجلترا · الدوري الممتاز', teams: { 'مانشستر سيتي': 1.45, 'ليفربول': 1.4, 'أرسنال': 1.4, 'تشيلسي': 1.2, 'توتنهام': 1.1, 'مانشستر يونايتد': 1.1, 'نيوكاسل': 1.15, 'أستون فيلا': 1.15, 'إيفرتون': 0.9, 'وست هام': 0.9 } },
  { sport: 'football', name: 'إسبانيا · الدوري الإسباني', teams: { 'ريال مدريد': 1.45, 'برشلونة': 1.45, 'أتلتيكو مدريد': 1.25, 'أتلتيك بيلباو': 1.1, 'ريال سوسيداد': 1, 'فالنسيا': 0.9, 'إشبيلية': 0.95, 'بيتيس': 1.05 } },
  { sport: 'football', name: 'إيطاليا · الدوري الإيطالي', teams: { 'إنتر ميلان': 1.35, 'يوفنتوس': 1.2, 'ميلان': 1.2, 'نابولي': 1.3, 'روما': 1.1, 'لاتسيو': 1.05, 'أتالانتا': 1.2, 'فيورنتينا': 1 } },
  { sport: 'basketball', name: 'أمريكا · دوري السلة', teams: { 'بوسطن سلتكس': 1.05, 'دنفر ناغتس': 1.04, 'لوس أنجلوس ليكرز': 1.01, 'غولدن ستيت ووريورز': 1.01, 'ميلووكي باكس': 1.01, 'فينيكس صنز': 1, 'ميامي هيت': 1, 'دالاس مافريكس': 1.01, 'نيويورك نيكس': 1.03, 'أوكلاهوما ثاندر': 1.06 } },
  { sport: 'handball', name: 'الجزائر · البطولة الوطنية لكرة اليد', teams: { 'مولودية الجزائر': 1.08, 'شبيبة سكيكدة': 1.03, 'أولمبي عنابة': 1, 'برج بوعريريج': 1.02, 'وفاق عين التوتة': 1, 'نادي الأبيار': 0.98 } },
];

const SPORTS = {
  football: { minutes: 90, base: 1.3, drift: 0.015 },
  basketball: { minutes: 48, base: 112, sdDiff: 12.5, sdTotal: 12.5, drift: 0.0015 },
  handball: { minutes: 60, base: 28, sdDiff: 7.4, sdTotal: 7.4, drift: 0.004 },
};

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const between = (min, max) => min + Math.random() * (max - min);
const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
function poisson(lambda) {
  const limit = Math.exp(-lambda);
  let k = 0;
  for (let p = Math.random(); p > limit; p *= Math.random()) k++;
  return k;
}
const pmf = (lambda) => {
  const out = [Math.exp(-lambda)];
  for (let k = 1; k <= 12; k++) out.push((out[k - 1] * lambda) / k);
  return out;
};
/** Normal cumulative distribution (Abramowitz-Stegun 26.2.17). */
const phi = (x) => {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const tail = 0.39894228 * Math.exp((-x * x) / 2) * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x > 0 ? 1 - tail : tail;
};

/** Probability to decimal price with the margin applied; null means suspended. */
function price(p) {
  const odds = Math.round(100 / (p * MARGIN)) / 100;
  return odds >= 1.01 && odds <= 100 ? odds : null;
}

export function priceMarkets(sport, homeRate, awayRate, played, home, away, line) {
  const spec = SPORTS[sport];
  const left = Math.max(0.02, (spec.minutes - played) / spec.minutes);

  if (sport === 'football') {
    const H = pmf(homeRate * left);
    const A = pmf(awayRate * left);
    let pHome = 0, pDraw = 0, pAway = 0, over = 0, both = 0;
    for (let i = 0; i < H.length; i++) {
      for (let j = 0; j < A.length; j++) {
        const p = H[i] * A[j];
        const h = home + i, a = away + j;
        if (h > a) pHome += p; else if (h < a) pAway += p; else pDraw += p;
        if (h + a > 2.5) over += p;
        if (h > 0 && a > 0) both += p;
      }
    }
    return {
      h2h: { home: price(pHome), draw: price(pDraw), away: price(pAway) },
      dc: { '1X': price(pHome + pDraw), 12: price(pHome + pAway), X2: price(pDraw + pAway) },
      totals: { line: 2.5, over: price(over), under: price(1 - over) },
      btts: { yes: price(both), no: price(1 - both) },
    };
  }

  const mean = home - away + (homeRate - awayRate) * left;
  const sd = spec.sdDiff * Math.sqrt(left);
  const totalMean = home + away + (homeRate + awayRate) * left;
  const over = 1 - phi((line - totalMean) / (spec.sdTotal * Math.sqrt(left)));
  const h2h = sport === 'basketball'
    ? { home: price(phi(mean / sd)), away: price(phi(-mean / sd)) }
    : { home: price(1 - phi((0.5 - mean) / sd)), draw: price(phi((0.5 - mean) / sd) - phi((-0.5 - mean) / sd)), away: price(phi((-0.5 - mean) / sd)) };
  return { h2h, totals: { line, over: price(over), under: price(1 - over) } };
}

function createFixture(startsAt, busy) {
  for (let attempt = 0; attempt < 60; attempt++) {
    const league = LEAGUES[Math.random() < 0.72 ? Math.floor(Math.random() * 4) : 4 + Math.floor(Math.random() * 2)];
    const names = Object.keys(league.teams);
    const home = pick(names);
    const away = pick(names);
    if (home === away || busy(`${league.sport}|${home}`, startsAt) || busy(`${league.sport}|${away}`, startsAt)) continue;

    const { base } = SPORTS[league.sport];
    const edge = league.teams[home] / league.teams[away];
    const boost = league.sport === 'football' ? 1.12 : 1.02; // home advantage
    const homeRate = base * edge * boost;
    const awayRate = base / edge;
    return {
      id: `sim-${startsAt.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      sport: league.sport, league: league.name, home, away, startsAt,
      status: 'upcoming', homeScore: null, awayScore: null, minute: null, detail: null, markets: {},
      meta: { baseHome: homeRate, baseAway: awayRate, mood: 0, homeRate, awayRate, line: league.sport === 'football' ? 2.5 : Math.round(homeRate + awayRate) + 0.5, end: SPORTS[league.sport].minutes, pause: 0 },
    };
  }
  return null;
}

/** Pre-match market movement: wanders around the true strength, never away from it. */
export function drift(meta, size) {
  meta.mood = meta.mood * 0.95 + gauss() * size;
  meta.homeRate = meta.baseHome * Math.exp(meta.mood);
  meta.awayRate = meta.baseAway * Math.exp(-meta.mood);
}

function reprice(m) {
  m.markets = priceMarkets(m.sport, m.meta.homeRate, m.meta.awayRate, m.minute ?? 0, m.homeScore ?? 0, m.awayScore ?? 0, m.meta.line);
}

/** Advances a live match by one minute of play. */
export function playMinute(m) {
  const spec = SPORTS[m.sport];
  if (m.meta.pause > 0) {
    m.meta.pause--;
    if (m.meta.pause > 0) return;
  }
  m.minute++;
  if (m.sport === 'football') {
    if (Math.random() < m.meta.homeRate / 90) m.homeScore++;
    else if (Math.random() < m.meta.awayRate / 90) m.awayScore++;
  } else if (m.sport === 'basketball') {
    m.homeScore += Math.max(0, Math.round(m.meta.homeRate / 48 + gauss() * 1.25));
    m.awayScore += Math.max(0, Math.round(m.meta.awayRate / 48 + gauss() * 1.25));
  } else {
    m.homeScore += poisson(m.meta.homeRate / 60);
    m.awayScore += poisson(m.meta.awayRate / 60);
  }

  const half = spec.minutes / 2;
  if (m.minute === half) { m.meta.pause = 3; m.detail = 'استراحة'; }
  else if (m.sport === 'basketball') m.detail = m.minute > 48 ? 'وقت إضافي' : `الربع ${Math.min(4, Math.floor(m.minute / 12) + 1)}`;
  else m.detail = m.minute < half ? 'الشوط الأول' : 'الشوط الثاني';

  if (m.sport === 'football' && m.minute === 90) m.meta.end = 90 + Math.floor(between(1, 6));
  if (m.minute >= m.meta.end) {
    if (m.sport === 'basketball' && m.homeScore === m.awayScore) m.meta.end += 5;
    else { m.status = 'finished'; m.detail = null; m.minute = null; m.markets = {}; return; }
  }
  reprice(m);
}

export function createSimulator({ secondsPerMinute, store }) {
  let matches = new Map();
  let timer;

  const busy = (key, startsAt) =>
    [...matches.values()].some((m) => (key === `${m.sport}|${m.home}` || key === `${m.sport}|${m.away}`) && Math.abs(m.startsAt - startsAt) < 10 * HOUR && m.status !== 'finished');

  function add(startsAt) {
    const m = createFixture(startsAt, busy);
    if (!m) return null;
    reprice(m);
    matches.set(m.id, m);
    return m;
  }

  function seed(now) {
    const fresh = [];
    for (let i = 0; i < TARGET_LIVE; i++) {
      const m = add(now - Math.floor(between(1, 80)) * MIN);
      if (!m) continue;
      Object.assign(m, { status: 'live', homeScore: 0, awayScore: 0, minute: 0, detail: '' });
      const target = Math.floor(between(3, SPORTS[m.sport].minutes * 0.8));
      while (m.minute < target) playMinute(m);
      fresh.push(m);
    }
    for (let i = 0; i < 10; i++) {
      const m = createFixture(now - Math.floor(between(2, 9) * 12) * 5 * MIN, () => false);
      if (!m) continue;
      Object.assign(m, { status: 'live', homeScore: 0, awayScore: 0, minute: 0 });
      while (m.status === 'live') playMinute(m);
      m.finishedAt = Math.min(now, m.startsAt + 110 * MIN);
      fresh.push(m);
    }
    return fresh;
  }

  /** Keeps a steady number of live and upcoming fixtures. */
  function topUp(now) {
    const fresh = [];
    const all = [...matches.values()];
    const soon = all.filter((m) => m.status === 'live' || m.startsAt < now + 3 * MIN).length;
    const later = all.filter((m) => m.status === 'upcoming' && m.startsAt >= now + 3 * MIN).length;
    if (soon < TARGET_LIVE) fresh.push(add(now + between(0.5, 3) * MIN));
    for (let i = later; i < TARGET_UPCOMING; i++) {
      // Two thirds within the next 10 hours, the rest up to 40 hours away.
      const at = now + (Math.random() < 0.66 ? between(0.1, 10) : between(10, 40)) * HOUR;
      fresh.push(add(Math.ceil(at / (5 * MIN)) * 5 * MIN));
    }
    return fresh.filter(Boolean);
  }

  function tick(now = Date.now()) {
    const changed = new Set(topUp(now));
    for (const m of matches.values()) {
      if (m.status === 'live') {
        playMinute(m);
        changed.add(m);
      } else if (m.startsAt <= now) {
        Object.assign(m, { status: 'live', homeScore: 0, awayScore: 0, minute: 0, detail: 'انطلقت' });
        reprice(m);
        changed.add(m);
      } else if (Math.random() < 0.12) {
        drift(m.meta, SPORTS[m.sport].drift);
        reprice(m);
        changed.add(m);
      }
    }
    store.upsert('simulator', [...changed], now);
    for (const m of matches.values()) if (m.status === 'finished') matches.delete(m.id);
  }

  return {
    name: 'simulator',
    simulated: true,
    start() {
      const now = Date.now();
      matches = new Map(store.active('simulator').map((row) => [row.id, { ...store.serialize(row), meta: JSON.parse(row.meta) }]));
      if (!matches.size) store.upsert('simulator', seed(now), now);
      tick(now);
      timer = setInterval(() => {
        try { tick(); } catch (error) { console.error('simulator tick failed:', error); }
      }, secondsPerMinute * 1000);
    },
    stop: () => clearInterval(timer),
    tick,
  };
}
