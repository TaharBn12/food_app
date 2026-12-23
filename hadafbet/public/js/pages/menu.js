import { html, points } from '../util.js';
import { state } from '../state.js';
import { icon } from '../icons.js';
import { start } from '../shell.js';

const group = (title, rows) => html`<h2 class="day">${title}</h2><ul class="menu-rows">${rows.filter(Boolean).map(([href, sign, label, note]) => html`<li><a href="${href}.html">
  <span class="disc">${icon(sign)}</span><span>${label}</span>${note && html`<b>${note}</b>`}${icon('next')}</a></li>`)}</ul>`;

start({
  render() {
    const { user } = state;
    return html`${user
      ? html`<section class="panel profile"><span class="disc">${icon('user')}</span><div><strong><bdi>${user.username}</bdi></strong><span class="muted">${points(user.balance)} نقطة</span></div>
          <button class="btn" data-action="logout">${icon('logout')}خروج</button></section>`
      : html`<section class="banner"><div><h2>ابدأ بـ 10,000 نقطة</h2><p>التسجيل مجاني، والنقاط بلا قيمة مالية.</p>
          <a class="btn white" href="register.html">إنشاء حساب</a> <a class="btn outline" href="login.html">دخول</a></div></section>`}
      ${user && group('حسابي', [['account', 'user', 'بيانات الحساب'], ['wallet', 'wallet', 'المحفظة', points(user.balance)], ['bets', 'clock', 'توقعاتي'], ['referrals', 'referrals', 'دعوة الأصدقاء'], user.admin && ['admin', 'admin', 'الإدارة']])}
      ${group('المباريات', [['live', 'live', 'مباشر'], ['upcoming', 'upcoming', 'القادمة'], ['results', 'results', 'النتائج'], ['favorites', 'star', 'المفضلة']])}
      ${group('الألعاب', [['rocket', 'live', 'الصاروخ'], ['dice', 'games', 'النرد'], ['penalty', 'football', 'ضربة جزاء']])}`;
  },
});
