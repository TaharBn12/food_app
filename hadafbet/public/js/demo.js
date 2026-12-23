/** Stands in for the server on a static host: runs the simulator in the visitor's browser. */
import { createSimulator } from './simulator.js'; // copied here by scripts/build-pages.js

const KEY = 'hb_demo';
const listeners = new Map();
const rows = new Map();
const history = new Map();

const serialize = ({ meta, oddsAt, ...m }) => structuredClone(m);
const store = {
  active: () => [...rows.values()].filter((m) => m.status !== 'finished').map((m) => ({ ...m, meta: JSON.stringify(m.meta) })),
  serialize,
  upsert(_, list, now) {
    for (const m of list) {
      const row = structuredClone(m);
      row.open = row.status === 'live' || (row.status === 'upcoming' && row.startsAt > now);
      if (row.status === 'finished') row.finishedAt ??= now;
      rows.set(row.id, row);
      if (row.markets.h2h) {
        const log = history.get(row.id) ?? [];
        const { home = null, draw = null, away = null } = row.markets.h2h;
        const last = log.at(-1);
        if (last?.home !== home || last?.draw !== draw || last?.away !== away) log.push({ at: now, home, draw, away });
        history.set(row.id, log.slice(-300));
      }
    }
    const done = [...rows.values()].filter((m) => m.status === 'finished').sort((a, b) => b.finishedAt - a.finishedAt);
    for (const m of done.slice(80)) { rows.delete(m.id); history.delete(m.id); }
    // Survives a page reload in the same tab.
    try { sessionStorage.setItem(KEY, JSON.stringify([...rows.values()])); } catch { /* storage unavailable */ }
    listeners.get('matches')?.({ data: JSON.stringify(list.map((m) => serialize(rows.get(m.id)))) });
  },
};

try { for (const m of JSON.parse(sessionStorage.getItem(KEY)) ?? []) rows.set(m.id, m); } catch { /* start fresh */ }
createSimulator({ secondsPerMinute: 4, store }).start();

export const stream = { addEventListener: (type, fn) => listeners.set(type, fn), close: () => listeners.clear() };

export async function api(path) {
  if (path === 'state') return { user: null, matches: [...rows.values()].map(serialize), provider: { simulated: true }, rules: {} };
  const id = /^matches\/(.+)$/.exec(path)?.[1];
  if (id && rows.has(id)) return { match: serialize(rows.get(id)), history: history.get(id) ?? [] };
  if (id) throw Object.assign(new Error('المباراة غير موجودة'), { status: 404 });
  throw Object.assign(new Error('هذه الميزة تُفتح عند تشغيل الخادم'), { status: 503 });
}
