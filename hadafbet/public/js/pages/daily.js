import { html, price, toast } from '../util.js';
import { selectionName, state } from '../state.js';
import { badge, dailyPicks } from '../matches.js';
import { isPicked, toggle } from '../slip.js';
import { start } from '../shell.js';

function view() {
  const picks = dailyPicks();
  if (!picks.length) return html`<p class="empty box">لا توجد مباريات مفتوحة الآن.</p>`;
  const total = picks.reduce((t, { match, selection }) => t * match.markets.h2h[selection], 1);
  return html`${picks.map(({ match, selection }) => html`<article class="panel pick"><a href="match.html?id=${match.id}">${badge(match.home, match.homeLogo)}${badge(match.away, match.awayLogo)} <bdi>${match.home} - ${match.away}</bdi></a>
      <p><span>${selectionName('h2h', selection, null, match)}</span><b>${price(match.markets.h2h[selection])}</b></p></article>`)}
    <section class="panel"><p class="total"><span>السعر الإجمالي (${picks.length})</span><b>${price(total)}</b></p>
      <button class="btn primary wide" data-action="daily-add">أضف الكل إلى القسيمة</button>
      <p class="muted">كلما زادت الاختيارات قلّ احتمال الربح. هذه ليست توقعات مضمونة.</p></section>`;
}

start({
  live: true,
  parent: 'menu',
  render: view,
  actions: {
    'daily-add': () => {
      for (const { match, selection } of dailyPicks()) if (!isPicked(match.id, 'h2h', selection)) toggle(match.id, 'h2h', selection);
      toast('أُضيفت إلى القسيمة', 'good');
    },
  },
});
