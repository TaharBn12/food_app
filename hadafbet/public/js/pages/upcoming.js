import { $, dayKey, dayName, html } from '../util.js';
import { byStatus, leagueName } from '../state.js';
import { byDay, byLeague, listOr } from '../matches.js';
import { draw, start } from '../shell.js';

let day = null; // null = the first day that has matches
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
    const all = byStatus('upcoming');
    const days = [...new Map(all.map((m) => [dayKey(m.startsAt), m.startsAt]))];
    const shown = days.some(([key]) => key === day) ? day : days[0]?.[0];
    return html`${days.length > 0 && html`<div class="days" role="group" aria-label="اليوم">${days.map(([key, at]) => html`<button data-action="day" data-day="${key}" aria-pressed="${key === shown}">${dayName(at)}
        <b>${all.filter((m) => dayKey(m.startsAt) === key).length}</b></button>`)}</div>`}
      ${listOr(all.filter((m) => dayKey(m.startsAt) === shown), byLeague, 'لا توجد مباريات قادمة حاليًا.')}`;
  },
  actions: { day: (el) => { day = el.dataset.day; draw(); $(`[data-day="${day}"]`)?.focus(); } },
});
