import { dayKey, groupBy, html } from '../util.js';
import { byStatus, leagueName, leagueRank, shows, state } from '../state.js';
import { byLeague, cards, leagueRows, listOr, mostFollowed, sectionHead } from '../matches.js';
import { icon } from '../icons.js';
import { gameCards } from '../games.js';
import { start } from '../shell.js';

const isToday = (m) => dayKey(m.startsAt) === dayKey(Date.now());
const byRank = (a, b) => leagueRank(a[0]) - leagueRank(b[0]) || b[1].length - a[1].length;

start({
  live: true,
  render() {
    const live = byStatus('live');
    const upcoming = byStatus('upcoming');
    const today = upcoming.filter(isToday);
    const events = [...groupBy([...live, ...upcoming], (m) => m.league)].filter(([league]) => leagueRank(league) < 500).sort(byRank).slice(0, 4);
    const topLive = mostFollowed(live);
    const soon = mostFollowed(upcoming.filter((m) => m.startsAt < Date.now() + 4 * 86_400_000));
    return html`
      ${!state.user && html`<section class="banner"><div><h2>${state.site.banner.title}</h2>
        <p>${state.site.banner.text}</p><a class="btn white" href="register.html">إنشاء حساب</a></div></section>`}
      ${shows('games') && gameCards()}
      ${shows('daily') && html`<a class="strip" href="daily.html">${icon('stack')}<span><strong>تراكمي اليوم</strong><small>اختيارات جاهزة بضغطة واحدة</small></span></a>`}
      ${events.length > 0 && html`${sectionHead('أهم البطولات')}<div class="events">${events.map(([league, list]) => html`<a class="event" href="sport.html?sport=${list[0].sport}&league=${encodeURIComponent(league)}">
        <span class="disc">${icon(list[0].sport)}</span><strong><bdi>${leagueName(league)}</bdi></strong><i aria-hidden="true"></i></a>`)}</div>`}
      ${topLive.length > 0 && html`${sectionHead('أبرز المباشر', 'رياضة', 'live.html')}${cards('أبرز المباريات المباشرة', topLive)}`}
      ${soon.length > 0 && html`${sectionHead('أبرز القادمة', 'رياضة', 'upcoming.html')}${cards('أبرز المباريات القادمة', soon)}`}
      ${live.length > 0 && html`${sectionHead('بطولات مباشرة', 'رياضة', 'live.html')}${leagueRows([...groupBy(live, (m) => m.league)].sort(byRank).slice(0, 6))}`}
      ${sectionHead('مباريات اليوم', 'رياضة', 'upcoming.html')}
      ${listOr([...today].sort((a, b) => leagueRank(a.league) - leagueRank(b.league)).slice(0, 60), byLeague, upcoming.length ? 'لم تبقَ مباريات اليوم. اضغط «الكل» لترى الأيام القادمة.' : 'لا توجد مباريات متاحة الآن. حدّث الصفحة بعد قليل.')}`;
  },
});
