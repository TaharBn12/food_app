import { $, groupBy, html } from '../util.js';
import { CATALOG_SPORTS } from '../shared/catalog.js';
import { SPORTS, byStatus, leagueName, leagueRank } from '../state.js';
import { byDay, byLeague, leagueRows, listOr } from '../matches.js';
import { startsWithin } from '../sports.js';
import { params, start } from '../shell.js';

const filter = { sport: params.get('sport'), league: params.get('league') };
const when = params.get('when'); // 'live' or 'soon'; without it both are shown
const within = Number(params.get('within')) || 0;
const title = (filter.league && leagueName(filter.league)) ?? SPORTS[filter.sport] ?? 'كل الرياضات';
$('h1').textContent = title;
document.title = `${title} | هدف بت`;

/** A sport with more matches than this is shown as its competitions first. */
const SHORT = 30;

start({
  live: true,
  render() {
    const live = when === 'soon' ? [] : byStatus('live', filter);
    const upcoming = when === 'live' ? [] : byStatus('upcoming', filter).filter(startsWithin(within));
    const back = html`<p class="back-link"><a href="${when === 'live' ? 'live.html' : 'upcoming.html'}">كل الرياضات</a>${filter.sport in CATALOG_SPORTS && html` · <a href="leagues.html?sport=${filter.sport}">كل البطولات</a>`}${filter.league && filter.sport && html` · <a href="sport.html?${new URLSearchParams([...params].filter(([k]) => k !== 'league'))}">${SPORTS[filter.sport]}</a>`}</p>`;
    if (!filter.league && live.length + upcoming.length > SHORT) {
      const leagues = [...groupBy([...live, ...upcoming], (m) => m.league)].sort((a, b) => leagueRank(a[0]) - leagueRank(b[0]) || leagueName(a[0]).localeCompare(leagueName(b[0])));
      return html`${back}${leagueRows(leagues, `${when ? `&when=${when}` : ''}${within ? `&within=${within}` : ''}`)}`;
    }
    return html`${back}${live.length > 0 && html`<h2 class="day">مباشر الآن</h2>${byLeague(live)}`}
      ${when === 'live' ? !live.length && html`<p class="empty box">لا توجد مباريات جارية هنا الآن.</p>` : listOr(upcoming, byDay, 'لا توجد مباريات قادمة هنا حاليًا.')}`;
  },
});
