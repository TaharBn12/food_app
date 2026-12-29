/** The favorites page and its two sibling pages: each tab is a page of its own. */
import { groupBy, html, store } from './util.js';
import { byStatus, state } from './state.js';
import { byDay, card, leagueRows, mostFollowed, sectionHead } from './matches.js';
import { icon } from './icons.js';
import { isFav } from './fav.js';
import { PAGE, start } from './shell.js';

/** [id, page file, label, icon] */
const TABS = [
  ['events', 'favorites.html', 'المباريات', 'stack'],
  ['leagues', 'favorites-leagues.html', 'البطولات', 'star'],
  ['viewed', 'favorites-viewed.html', 'شوهدت', 'eye'],
];

const grid = (list) => html`<div class="card-grid">${list.map(card)}</div>`;
const empty = (sign, title, note) => html`<div class="empty"><span class="disc big-disc">${icon(sign)}</span><h2>${title}</h2><p>${note}</p></div>`;

function view(which) {
  const open = [...byStatus('live'), ...byStatus('upcoming')];
  const all = [...open, ...byStatus('finished').reverse()];
  const saved = store.read('hb_viewed', []);
  const tab = TABS.some(([id]) => id === which) ? which : 'events';
  const lists = {
    events: () => {
      const matches = all.filter((m) => isFav('match', m.id));
      return matches.length ? grid(matches) : html`${empty('stack', 'قائمة مبارياتك فارغة', 'اضغط على النجمة بجانب أي مباراة لتصل إليها بسرعة.')}
        ${open.length > 0 && html`${sectionHead('مقترحة لك')}${grid(mostFollowed(open, 6))}`}`;
    },
    leagues: () => {
      const leagues = open.filter((m) => isFav('league', m.league));
      return leagues.length ? html`${leagueRows([...groupBy(leagues, (m) => m.league)])}${byDay(leagues)}` : empty('star', 'لا توجد بطولات', 'اضغط على النجمة بجانب اسم أي بطولة.');
    },
    viewed: () => {
      const matches = (Array.isArray(saved) ? saved : []).map((id) => state.matches.get(id)).filter(Boolean);
      return matches.length ? grid(matches) : empty('eye', 'لم تشاهد أي مباراة بعد', 'المباريات التي تفتحها تظهر هنا.');
    },
  };
  return html`<nav class="menu-tabs three" aria-label="أقسام المفضلة">${TABS.map(([id, page, name, sign]) => html`<a href="${page}" ${id === tab && html`aria-current="page"`}>${icon(sign)}<span>${name}</span></a>`)}</nav>${lists[tab]()}`;
}

/** Draws one favorites tab; the bottom navigation keeps highlighting «المفضلة». */
export function showFavorites(which) {
  const current = TABS.find(([, page]) => page === `${PAGE}.html`)?.[0] ?? which;
  start({ live: true, favs: true, parent: 'favorites', render: () => view(current) });
}
