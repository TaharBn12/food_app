import { groupBy, html } from '../util.js';
import { byStatus } from '../state.js';
import { byDay, card, leagueRows, sectionHead } from '../matches.js';
import { isFav } from '../fav.js';
import { start } from '../shell.js';

start({
  live: true,
  favs: true,
  render() {
    const open = [...byStatus('live'), ...byStatus('upcoming')];
    const matches = [...open, ...byStatus('finished').reverse()].filter((m) => isFav('match', m.id));
    const leagues = open.filter((m) => isFav('league', m.league));
    if (!matches.length && !leagues.length) return html`<div class="empty box"><p>اضغط على النجمة بجانب أي مباراة أو بطولة لتجدها هنا.</p><a class="btn primary" href="upcoming.html">تصفح المباريات</a></div>`;
    return html`${matches.length > 0 && html`${sectionHead('المباريات')}<div class="card-grid">${matches.map(card)}</div>`}
      ${leagues.length > 0 && html`${sectionHead('البطولات')}${leagueRows([...groupBy(leagues, (m) => m.league)])}${byDay(leagues)}`}`;
  },
});
