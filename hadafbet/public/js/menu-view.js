/** The menu page and its three sibling pages: each tab is a page of its own. */
import { DZD, html, money } from './util.js';
import { byStatus, leagueName, leagueRank, shows, state } from './state.js';
import { icon } from './icons.js';
import { gameCards } from './games.js';
import { PAGE, start } from './shell.js';

/** [id, page file, label, icon] */
const TABS = [
  ['top', 'menu.html', 'الأبرز', 'top'],
  ['sports', 'menu-sports.html', 'الرياضة', 'football'],
  ['games', 'menu-games.html', 'الألعاب', 'games'],
  ['other', 'menu-other.html', 'أخرى', 'menu'],
];

/** [page, icon, title, note, section the admin can hide] */
const rows = (list) => html`<ul class="tiles">${list.filter((row) => row && (!row[4] || shows(row[4]))).map(([href, sign, label, note]) => html`<li><a href="${href}">
  <span class="disc">${icon(sign)}</span><span><strong>${label}</strong><small>${note}</small></span></a></li>`)}</ul>`;

const LIVE = ['live.html', 'clock', 'مباشر', 'المباريات الجارية الآن'];
const SOON = ['upcoming.html', 'upcoming', 'قبل المباراة', 'توقع على المباريات القادمة'];
const DAILY = ['daily.html', 'stack', 'تراكمي اليوم', 'اختيارات جاهزة بضغطة واحدة', 'daily'];
const RESULTS = ['results.html', 'results', 'النتائج', 'نتائج المباريات السابقة', 'results'];
const PROMO = ['promo.html', 'gift', 'أكواد الهدايا', 'أدخل رمزًا واحصل على رصيد', 'promo'];
const SUPPORT = ['support.html', 'support', 'الدعم', 'راسلنا وسنساعدك', 'support'];
const CLUB = ['referrals.html', 'referrals', 'نادي الأبطال', 'ادعُ أصدقاءك وارفع مستواك', 'referrals'];
const FAVORITES = ['favorites.html', 'star', 'المفضلة', 'مبارياتك وبطولاتك', 'favorites'];

function leagues() {
  const found = new Map();
  for (const m of [...byStatus('live'), ...byStatus('upcoming')]) if (leagueRank(m.league) < 500) found.set(m.league, m.sport);
  return [...found].sort((a, b) => leagueRank(a[0]) - leagueRank(b[0])).slice(0, 8);
}

const views = {
  top: () => html`<div class="events tall">${leagues().map(([league, sport]) => html`<a class="event" href="sport.html?sport=${sport}&league=${encodeURIComponent(league)}">
      <span class="disc">${icon(sport)}</span><strong><bdi>${leagueName(league)}</bdi></strong><i aria-hidden="true"></i></a>`)}</div>
    ${rows([LIVE, SOON, DAILY, ['games.html', 'games', 'ألعاب سريعة', 'العب برصيدك', 'games'], ['casino.html', 'games', 'الكازينو', 'بلاك جاك وألعاب المزوّد', 'games'], PROMO, CLUB, SUPPORT])}`,
  sports: () => rows([LIVE, SOON, DAILY, RESULTS, FAVORITES]),
  games: () => (shows('games') ? html`<section class="panel"><h2>كل الألعاب</h2>${gameCards()}</section>
    <a class="strip" href="casino.html">${icon('games')}<span><strong>الكازينو</strong><small>بلاك جاك وألعاب المزوّد</small></span></a>` : html`<p class="empty box">الألعاب متوقفة حاليًا.</p>`),
  other: () => html`<a class="strip" href="settings.html">${icon('lock')}<span><strong>حسّن أمان حسابك</strong><small>كلمة المرور وسجل الدخول</small></span></a>
    ${rows([
      state.user && ['wallet.html', 'wallet', 'إدارة الحساب', 'رصيدك وسجل العمليات'],
      state.user && ['messages.html', 'mail', 'الرسائل', state.user.unread ? `${state.user.unread} جديدة` : 'أخبار الموقع'],
      PROMO, SUPPORT, ['info.html', 'info', 'معلومات', 'من نحن وشروط الاستعمال'], ['settings.html', 'gear', 'الإعدادات', 'المظهر ونوع الأسعار'],
      state.user?.admin && ['admin.html', 'admin', 'الإدارة', 'المحتوى والمستخدمون'],
    ])}`,
};

function view(which) {
  const { user } = state;
  const tab = views[which] ? which : 'top';
  return html`${user
      ? html`<div class="who"><span class="disc">${icon('user')}</span><a href="account.html"><strong><bdi>${user.firstName ? `${user.firstName} ${user.lastName}` : user.username}</bdi></strong><span>الملف الشخصي</span></a></div>
        <div class="wallet-bar"><a href="wallet.html">${icon('wallet')}<b>${money(user.balance)}</b> ${DZD}</a><a class="btn primary" href="deposit.html">+ إيداع</a></div>`
      : html`<section class="banner"><div><h2>سجّل وابدأ الآن</h2><p>أودع برصيدك، ومكافأة 100% على أول إيداع.</p>
          <a class="btn white" href="register.html">إنشاء حساب</a> <a class="btn outline" href="login.html">دخول</a></div></section>`}
    <nav class="menu-tabs" aria-label="أقسام القائمة">${TABS.map(([id, page, name, sign]) => html`<a href="${page}" ${id === tab && html`aria-current="page"`}>${icon(sign)}<span>${name}</span></a>`)}</nav>
    ${views[tab]()}`;
}

/** Draws the menu page for one tab; the bottom navigation keeps highlighting «القائمة». */
export function showMenu(which) {
  const current = TABS.find(([, page]) => page === `${PAGE}.html`)?.[0] ?? which;
  start({ live: true, parent: 'menu', render: () => view(current) });
}
