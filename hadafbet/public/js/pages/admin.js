import { api, html, points, shortDate, toast } from '../util.js';
import { panels, saveContent } from '../admin-content.js';
import { draw, reload, start } from '../shell.js';

const TABS = [['users', 'المستخدمون'], ['content', 'المحتوى'], ['messages', 'الرسائل'], ['support', 'الدعم'], ['promos', 'الهدايا']];
let tab = TABS.some(([id]) => `#${id}` === location.hash) ? location.hash.slice(1) : 'users';
let search = '';
let page = 0;

const when = (at) => html`<bdi dir="ltr">${shortDate(at)}</bdi>`;
const mark = (user) => html`${user.blocked && html`<span class="badge lost">موقوف</span>`}${user.admin && html`<span class="badge won">مدير</span>`}
  ${!user.verified && html`<span class="badge pending">بريد غير مؤكد</span>`}`;

const mailBox = ({ enabled, lastError }) => (!enabled || lastError) && html`<section class="panel"><h2>البريد</h2>${enabled
  ? html`<p>فشل آخر إرسال، ${when(lastError.at)}:</p><p dir="ltr"><code>${lastError.message}</code></p>`
  : html`<p>إرسال البريد متوقف. أضف <code>BREVO_API_KEY</code> و <code>MAIL_FROM</code> في إعدادات الخادم.</p>`}</section>`;

const heldBox = (held) => html`<section class="panel"><h2>إحالات قيد المراجعة (${held.length})</h2>${held.length
  ? html`<p class="lead">حسابات كثيرة سُجلت من عنوان واحد لنفس الداعي. القبول يعطي المدعو مكافأته ويحسب إحالته، والرفض يفصله عن الداعي.</p>
    <div class="table-wrap"><table><thead><tr><th>المدعو</th><th>القرار</th><th>الداعي</th><th>من العنوان نفسه</th><th>مجموع اللعب</th><th>التسجيل</th></tr></thead>
    <tbody>${held.map((u) => html`<tr><td><bdi>${u.username}</bdi><br><small class="muted"><bdi>${u.email}</bdi></small> ${mark(u)}</td><td class="row-actions"><button class="btn primary" data-action="review" data-id="${u.id}" data-approve="1">قبول</button><button class="btn" data-action="review" data-id="${u.id}">رفض</button></td>
      <td><bdi>${u.referrer}</bdi></td><td>${u.sameIp}</td>
      <td>${points(u.wagered)}</td><td>${when(u.created_at)}</td></tr>`)}</tbody></table></div>`
  : html`<p class="empty">لا توجد إحالات تنتظر المراجعة.</p>`}</section>`;

const usersBox = ({ users, more }) => html`<section class="panel"><h2>المستخدمون</h2>
  <form class="inline-form" role="search"><div class="field"><label for="f-q">ابحث بالاسم أو البريد</label><input id="f-q" name="q" type="search" dir="auto" value="${search}"></div><button class="btn">بحث</button></form>
  ${users.length ? html`<div class="table-wrap"><table><thead><tr><th>المستخدم</th><th>الحساب</th><th>الرصيد</th><th>مجموع اللعب</th><th>التوقعات</th><th>الداعي</th><th>التسجيل</th></tr></thead>
    <tbody>${users.map((u) => html`<tr><td><bdi>${u.username}</bdi><br><small class="muted"><bdi>${u.email}</bdi></small> ${mark(u)}</td><td class="row-actions">${!u.admin && html`<button class="btn" data-action="block" data-id="${u.id}" data-name="${u.username}" data-blocked="${u.blocked ? '' : '1'}">${u.blocked ? 'إلغاء الإيقاف' : 'إيقاف'}</button>`}</td>
      <td>${points(u.balance)}</td><td>${points(u.wagered)}</td>
      <td>${u.bets}</td><td>${u.referrer ? html`<bdi>${u.referrer}</bdi>` : '–'}</td><td>${when(u.created_at)}</td></tr>`)}</tbody></table></div>`
  : html`<p class="empty">لا يوجد مستخدم بهذا الاسم أو البريد.</p>`}
  ${(page > 0 || more) && html`<div class="row-actions pager"><button class="btn" data-action="turn" data-by="-1" ${!page && html`disabled`}>الأحدث</button><button class="btn" data-action="turn" data-by="1" ${!more && html`disabled`}>الأقدم</button></div>`}</section>`;

const usersTab = (d) => html`<section class="panel"><dl class="stats">${[
    ['المستخدمون', d.counts.users], ['جدد خلال 24 ساعة', d.counts.today], ['بريد مؤكد', d.counts.verified], ['موقوفون', d.counts.blocked],
    ['التوقعات', d.counts.bets], ['توقعات مفتوحة', d.counts.openBets], ['نقاط لدى المستخدمين', points(d.counts.points)],
  ].map(([name, value]) => html`<div><dt>${name}</dt><dd>${value}</dd></div>`)}</dl></section>${mailBox(d.mail)}${heldBox(d.held)}${usersBox(d)}`;
const waiting = (d) => d.tickets.filter((t) => !t.reply).length;

start({
  auth: 'user',
  parent: 'menu',
  async load() {
    const [overview, list, content] = await Promise.all([api('admin/overview'), api(`admin/users?q=${encodeURIComponent(search)}&page=${page}`), api('admin/content')]);
    return { ...overview, ...list, ...content };
  },
  render: (d) => html`<div class="filters swipe" role="group">${TABS.map(([id, name]) => html`<button data-action="tab" data-tab="${id}" aria-pressed="${id === tab}">${name}${id === 'support' && waiting(d) > 0 && ` (${waiting(d)})`}</button>`)}</div>
    ${tab === 'users' ? usersTab(d) : panels[tab](d)}`,
  async submit(form) {
    if (form.dataset.form) {
      await saveContent(form);
      return reload();
    }
    search = form.q.value.trim();
    page = 0;
    await reload();
  },
  actions: {
    tab(el) { tab = el.dataset.tab; history.replaceState(null, '', `#${tab}`); draw(); },
    async drop(el) {
      if (!confirm('حذف هذه الرسالة؟')) return;
      await api(`admin/messages/${el.dataset.id}/delete`, {});
      await reload();
    },
    async 'promo-toggle'(el) {
      await api(`admin/promos/${el.dataset.code}`, { active: el.dataset.active === '1' });
      await reload();
    },
    async review(el) {
      const approve = el.dataset.approve === '1';
      el.disabled = true;
      try {
        await api(`admin/referrals/${el.dataset.id}`, { approve });
        toast(approve ? 'قُبلت الإحالة' : 'رُفضت الإحالة', 'good');
      } finally {
        await reload();
      }
    },
    async block(el) {
      const blocked = el.dataset.blocked === '1';
      if (blocked && !confirm(`إيقاف حساب ${el.dataset.name}؟ سيخرج من كل أجهزته ولن يستطيع الدخول.`)) return;
      await api(`admin/users/${el.dataset.id}`, { blocked });
      toast(blocked ? 'أُوقف الحساب' : 'أُلغي الإيقاف', 'good');
      await reload();
    },
    async turn(el) {
      page += Number(el.dataset.by);
      await reload();
    },
  },
});
