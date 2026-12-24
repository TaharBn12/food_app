/**
 * Every competition ESPN lists in each sport, with or without matches, and the coming
 * matches of one of them on demand. Shared by the server and the browser-only version.
 */
import { AppError } from '../errors.js';
import { FEEDS, espnDay, parseBoard } from './espn.js';

/** Our sport → the name ESPN files it under. Golf, racing and cricket are not two-sided or not listed. */
export const CATALOG_SPORTS = {
  football: 'soccer', tennis: 'tennis', basketball: 'basketball', hockey: 'hockey', volleyball: 'volleyball', baseball: 'baseball',
  american_football: 'football', australian_football: 'australian-football', rugby: 'rugby', rugby_league: 'rugby-league', mma: 'mma',
  lacrosse: 'lacrosse', field_hockey: 'field-hockey', water_polo: 'water-polo',
};
const LIST = 'https://site.api.espn.com/apis/site/v2/leagues/dropdown?limit=500&sport=';
const BOARD = 'https://site.api.espn.com/apis/site/v2/sports';
const DAY_MS = 86_400_000;
/** How many of a competition's next matches are kept. */
const MOST = 200;

/** "202612" plus n months. */
const monthAfter = (day, n) => {
  const count = Number(day.slice(0, 4)) * 12 + Number(day.slice(4, 6)) - 1 + n;
  return `${Math.floor(count / 12)}${String((count % 12) + 1).padStart(2, '0')}`;
};

/** store: { upsert(name, matches) } */
export function createCatalog({ store, fetchImpl = (...a) => fetch(...a) }) {
  const cache = new Map(); // key → { until, value: Promise }
  function cached(key, ms, make) {
    const hit = cache.get(key);
    if (hit && hit.until > Date.now()) return hit.value;
    const value = make();
    cache.set(key, { until: Date.now() + ms, value });
    value.catch(() => cache.delete(key)); // a failure is asked again
    return value;
  }
  async function get(url) {
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(25_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  }

  const leagues = async (sport) => {
    if (!Object.hasOwn(CATALOG_SPORTS, sport)) throw new AppError('الرياضة غير موجودة', 404);
    return cached(`list ${sport}`, DAY_MS, async () => {
      const data = await get(LIST + CATALOG_SPORTS[sport]).catch(() => { throw new AppError('تعذر جلب قائمة البطولات، حاول بعد قليل', 502); });
      return (data.leagues ?? []).filter((l) => /^[a-z0-9._-]+$/i.test(l.slug ?? '') && l.name).map((l) => {
        const logo = l.logos?.[0]?.href;
        return { slug: l.slug, name: l.name, logo: logo?.startsWith('https://a.espncdn.com/') ? logo : null };
      });
    });
  };

  /** { league, ids }: reads what is still to be played and stores it. */
  async function matches(sport, slug) {
    const league = (await leagues(sport)).find((l) => l.slug === slug);
    if (!league) throw new AppError('البطولة غير موجودة', 404);
    return cached(`${sport} ${slug}`, 600_000, async () => {
      const path = `${CATALOG_SPORTS[sport]}/${slug}`;
      const query = FEEDS.find((f) => f[1] === path)?.[2] ?? '';
      const today = espnDay(Date.now());
      const found = new Map();
      let answered = 0;
      const read = async (dates) => {
        const data = await get(`${BOARD}/${path}/scoreboard?dates=${dates}&limit=1000${query}`);
        answered++;
        for (const m of parseBoard(data, [sport, path], '')) {
          if (m.status === 'live' || (m.status === 'upcoming' && m.startsAt > Date.now())) found.set(m.id, { ...m, meta: { ...m.meta, slug } });
        }
      };
      if (sport === 'football') {
        // A football season fits in one answer a year.
        await Promise.allSettled([0, 1].map((n) => read(String(Number(today.slice(0, 4)) + n))));
      } else {
        // Other sports play too often for that: month by month, until something is found.
        await Promise.allSettled([0, 1].map((n) => read(monthAfter(today, n))));
        for (let n = 2; n < 12 && !found.size; n++) await read(monthAfter(today, n)).catch(() => {});
      }
      if (!answered) throw new AppError('تعذر جلب مباريات هذه البطولة، حاول بعد قليل', 502);
      const next = [...found.values()].sort((a, b) => a.startsAt - b.startsAt).slice(0, MOST);
      if (next.length) await store.upsert('espn', next);
      return { league, ids: next.map((m) => m.id) };
    });
  }

  return { leagues, matches };
}
