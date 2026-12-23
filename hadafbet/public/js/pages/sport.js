import { $, html } from '../util.js';
import { SPORTS, byStatus, leagueName } from '../state.js';
import { byDay, byLeague, listOr } from '../matches.js';
import { params, start } from '../shell.js';

const filter = { sport: params.get('sport'), league: params.get('league') };
const title = (filter.league && leagueName(filter.league)) ?? SPORTS[filter.sport] ?? 'كل الرياضات';
$('h1').textContent = title;
document.title = `${title} | هدف بت`;

start({
  live: true,
  render() {
    const live = byStatus('live', filter);
    return html`${live.length > 0 && html`<h2 class="day">مباشر الآن</h2>${byLeague(live)}`}
      ${listOr(byStatus('upcoming', filter), byDay, 'لا توجد مباريات قادمة هنا حاليًا.')}`;
  },
});
