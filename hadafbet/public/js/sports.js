/**
 * The sports list, as two tabs (live and before the match): a search box, "starting
 * within" filters and one row per sport with the number of its matches.
 */
import { $, groupBy, html } from './util.js';
import { SPORTS, SPORT_ORDER, byStatus, leagueName } from './state.js';
import { byDay, listOr } from './matches.js';
import { icon } from './icons.js';
import { draw, start } from './shell.js';

export const WITHIN = [[0, 'الكل'], [30, '30 دقيقة'], [60, 'ساعة'], [120, 'ساعتان'], [360, '6 ساعات'], [1440, '24 ساعة']];
export const startsWithin = (minutes) => (m) => !minutes || m.startsAt - Date.now() <= minutes * 60_000;
const rank = (sport) => (SPORT_ORDER.indexOf(sport) + 1 || 99);

export function sportsPage(status) {
  const live = status === 'live';
  let within = 0;
  $('#search').addEventListener('input', draw);
  if (location.hash === '#search') $('#search').focus();
  addEventListener('hashchange', () => $('#search').focus());

  start({
    live: true,
    render() {
      const words = $('#search').value.trim().toLowerCase();
      if (words) {
        const found = [...byStatus('live'), ...byStatus('upcoming')].filter((m) => `${m.home} ${m.away} ${m.league} ${leagueName(m.league)}`.toLowerCase().includes(words));
        return listOr(found.slice(0, 80), byDay, 'لا توجد مباراة أو بطولة بهذا الاسم.');
      }
      const list = byStatus(status).filter(startsWithin(within));
      const query = live ? 'when=live' : `when=soon${within ? `&within=${within}` : ''}`;
      return html`${!live && html`<div class="within swipe" data-swipe="within" role="group" aria-label="تبدأ خلال">${WITHIN.map(([minutes, name]) => html`<button data-action="within" data-minutes="${minutes}" aria-pressed="${minutes === within}">${name}</button>`)}</div>`}
        <a class="btn wide all-leagues" href="leagues.html">كل الرياضات والبطولات، حتى التي لا مباريات لها</a>
        ${listOr([...groupBy(list, (m) => m.sport)].sort((a, b) => rank(a[0]) - rank(b[0])), (groups) => html`<ul class="sport-rows">${groups.map(([sport, matches]) => html`<li>
          <a href="sport.html?sport=${sport}&${query}">${icon(sport)}<span>${SPORTS[sport] ?? SPORTS.other}</span><b class="num">${matches.length}</b></a></li>`)}</ul>`,
          live ? 'لا توجد مباريات جارية الآن.' : 'لا توجد مباريات قادمة في هذه المدة.')}`;
    },
    actions: { within: (el) => { within = Number(el.dataset.minutes); draw(); $(`[data-minutes="${within}"]`)?.focus(); } },
  });
}
