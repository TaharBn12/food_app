import { groupBy, html, store } from '../util.js';
import { byStatus, state } from '../state.js';
import { byDay, card, leagueRows, mostFollowed, sectionHead } from '../matches.js';
import { icon } from '../icons.js';
import { isFav } from '../fav.js';
import { draw, start } from '../shell.js';

const TABS = [['events', 'المباريات', 'stack'], ['leagues', 'البطولات', 'star'], ['viewed', 'شوهدت', 'eye']];
let tab = 'events';

const grid = (list) => html`<div class="card-grid">${list.map(card)}</div>`;
const empty = (sign, title, note) => html`<div class="empty"><span class="disc big-disc">${icon(sign)}</span><h2>${title}</h2><p>${note}</p></div>`;

function view() {
  const open = [...byStatus('live'), ...byStatus('upcoming')];
  const all = [...open, ...byStatus('finished').reverse()];
  const saved = store.read('hb_viewed', []);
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
  return html`<nav class="menu-tabs three">${TABS.map(([id, name, sign]) => html`<button data-action="fav-tab" data-tab="${id}" ${id === tab && html`aria-current="true"`}>${icon(sign)}<span>${name}</span></button>`)}</nav>${lists[tab]()}`;
}

start({ live: true, favs: true, render: view, actions: { 'fav-tab': (el) => { tab = el.dataset.tab; draw(); } } });
