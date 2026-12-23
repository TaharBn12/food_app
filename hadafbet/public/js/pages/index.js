import { dayKey, html } from '../util.js';
import { byStatus, state } from '../state.js';
import { byDay, byLeague, listOr, topMatches } from '../matches.js';
import { gameCards } from '../games.js';
import { start } from '../shell.js';

const isToday = (m) => dayKey(m.startsAt) === dayKey(Date.now());

start({
  live: true,
  render() {
    const upcoming = byStatus('upcoming');
    const today = upcoming.filter(isToday);
    return html`
      ${!state.user && html`<section class="banner"><div><h2>توقّع مباريات اليوم مجانًا</h2>
        <p>سجّل وابدأ بـ 10,000 نقطة افتراضية.</p></div><a class="btn white" href="register.html">إنشاء حساب</a></section>`}
      ${topMatches([...byStatus('live'), ...upcoming.filter((m) => m.startsAt < Date.now() + 4 * 86_400_000)])}
      <div class="section-head"><h2>مباشر الآن</h2><a href="live.html">كل المباشر</a></div>
      ${listOr(byStatus('live').slice(0, 10), byLeague, 'لا توجد مباريات جارية الآن.')}
      <div class="section-head"><h2>مباريات اليوم التي لم تبدأ</h2><a href="upcoming.html">كل القادمة</a></div>
      ${today.length ? byLeague(today) : listOr(upcoming.slice(0, 10), byDay, 'لا توجد مباريات متاحة الآن. حدّث الصفحة بعد قليل.')}
      <div class="section-head"><h2>الألعاب</h2></div>${gameCards()}`;
  },
});
