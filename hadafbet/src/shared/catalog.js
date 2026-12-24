/**
 * Every football competition ESPN lists, with or without matches, and the coming
 * matches of one of them on demand. Shared by the server and the browser-only version.
 */
import { AppError } from '../errors.js';
import { espnDay, parseBoard } from './espn.js';

const LIST = 'https://site.api.espn.com/apis/site/v2/leagues/dropdown?sport=soccer&limit=500';
const BOARD = 'https://site.api.espn.com/apis/site/v2/sports/soccer';
const DAY_MS = 86_400_000;
/** How many of a competition's next matches are kept. */
const MOST = 200;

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

  const leagues = () => cached('list', DAY_MS, async () => {
    const data = await get(LIST).catch(() => { throw new AppError('تعذر جلب قائمة البطولات، حاول بعد قليل', 502); });
    return (data.leagues ?? []).filter((l) => /^[a-z0-9._-]+$/i.test(l.slug ?? '') && l.name).map((l) => {
      const logo = l.logos?.[0]?.href;
      return { slug: l.slug, name: l.name, logo: logo?.startsWith('https://a.espncdn.com/') ? logo : null };
    });
  });

  /** { league, ids }: reads this year and the next and stores what is still to be played. */
  async function matches(slug) {
    const league = (await leagues()).find((l) => l.slug === slug);
    if (!league) throw new AppError('البطولة غير موجودة', 404);
    return cached(slug, 600_000, async () => {
      const year = Number(espnDay(Date.now()).slice(0, 4));
      const answers = await Promise.allSettled([year, year + 1].map((y) => get(`${BOARD}/${slug}/scoreboard?dates=${y}&limit=1000`)));
      const boards = answers.filter((a) => a.status === 'fulfilled').map((a) => a.value);
      if (!boards.length) throw new AppError('تعذر جلب مباريات هذه البطولة، حاول بعد قليل', 502);
      const all = boards.flatMap((data) => parseBoard(data, ['football', `soccer/${slug}`], ''));
      const found = [...new Map(all.map((m) => [m.id, m])).values()]
        .filter((m) => m.status === 'live' || (m.status === 'upcoming' && m.startsAt > Date.now()))
        .sort((a, b) => a.startsAt - b.startsAt).slice(0, MOST)
        .map((m) => ({ ...m, meta: { ...m.meta, slug } }));
      if (found.length) await store.upsert('espn', found);
      return { league, ids: found.map((m) => m.id) };
    });
  }

  return { leagues, matches };
}
