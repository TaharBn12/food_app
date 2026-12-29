/** The admin panel and its six sibling pages: each tab is a page of its own. */
import { DZD, api, html, money, points, shortDate, toast } from './util.js';
import { panels, saveContent } from './admin-content.js';
import { CURRENCIES, depositCredit } from './shared/deposits.js';
import { PAGE, draw, reload, start } from './shell.js';

/** [id, page file, label] */
const TABS = [
  ['users', 'admin.html', 'المستخدمون'],
  ['deposits', 'admin-deposits.html', 'الإيداع'],
  ['withdrawals', 'admin-withdrawals.html', 'السحب'],
  ['content', 'admin-content.html', 'المحتوى'],
  ['messages', 'admin-messages.html', 'الرسائل'],
  ['support', 'admin-support.html', 'الدعم'],
  ['promos', 'admin-promos.html', 'الهدايا'],
  ['chicken', 'admin-chicken-road.html', 'تشيكن رود'],
];
const STATUS = { pending: 'قيد المراجعة', approved: 'مقبول', rejected: 'مرفوض' };
const BADGE = { pending: 'pending', approved: 'won', rejected: 'lost' };
const WSTATUS = { pending: 'قيد المراجعة', approved: 'مقبول', paid: 'مدفوع', rejected: 'مرفوض' };
const WBADGE = { pending: 'pending', approved: 'won', rejected: 'lost' };
let search = '';
let page = 0;
let depositStatus = '';
let depositQuery = '';
let depositOldest = false;
let withdrawStatus = '';
let withdrawQuery = '';
let withdrawOldest = false;
const WITHDRAW_FILTERS = [['', 'الكل'], ['pending', 'قيد المراجعة'], ['approved', 'مقبول'], ['paid', 'مدفوع'], ['rejected', 'مرفوض']];
const DEPOSIT_FILTERS = [['', 'الكل'], ['pending', 'قيد المراجعة'], ['approved', 'مقبول'], ['rejected', 'مرفوض']];
const receipts = new Map();
const creditOf = (d) => (d.status === 'pending' ? depositCredit(d.amount, d.currency) : d.points);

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
      <td>${money(u.wagered)} ${DZD}</td><td>${when(u.created_at)}</td></tr>`)}</tbody></table></div>`
  : html`<p class="empty">لا توجد إحالات تنتظر المراجعة.</p>`}</section>`;

const usersBox = ({ users, more }) => html`<section class="panel"><h2>المستخدمون</h2>
  <form class="inline-form" role="search"><div class="field"><label for="f-q">ابحث بالاسم أو البريد</label><input id="f-q" name="q" type="search" dir="auto" value="${search}"></div><button class="btn">بحث</button></form>
  ${users.length ? html`<div class="table-wrap"><table><thead><tr><th>المستخدم</th><th>الحساب</th><th>الرصيد</th><th>مجموع اللعب</th><th>التوقعات</th><th>الداعي</th><th>التسجيل</th></tr></thead>
    <tbody>${users.map((u) => html`<tr><td><bdi>${u.username}</bdi><br><small class="muted"><bdi>${u.email}</bdi></small> ${mark(u)}</td><td class="row-actions">${!u.admin && html`<button class="btn" data-action="block" data-id="${u.id}" data-name="${u.username}" data-blocked="${u.blocked ? '' : '1'}">${u.blocked ? 'إلغاء الإيقاف' : 'إيقاف'}</button>`}</td>
      <td>${money(u.balance)} ${DZD}</td><td>${money(u.wagered)} ${DZD}</td>
      <td>${u.bets}</td><td>${u.referrer ? html`<bdi>${u.referrer}</bdi>` : '–'}</td><td>${when(u.created_at)}</td></tr>`)}</tbody></table></div>`
  : html`<p class="empty">لا يوجد مستخدم بهذا الاسم أو البريد.</p>`}
  ${(page > 0 || more) && html`<div class="row-actions pager"><button class="btn" data-action="turn" data-by="-1" ${!page && html`disabled`}>الأحدث</button><button class="btn" data-action="turn" data-by="1" ${!more && html`disabled`}>الأقدم</button></div>`}</section>`;

const usersTab = (d) => html`<section class="panel"><dl class="stats">${[
    ['المستخدمون', d.counts.users], ['جدد خلال 24 ساعة', d.counts.today], ['بريد مؤكد', d.counts.verified], ['موقوفون', d.counts.blocked],
    ['التوقعات', d.counts.bets], ['توقعات مفتوحة', d.counts.openBets], ['إجمالي أرصدة المستخدمين', html`${money(d.counts.points)} ${DZD}`],
  ].map(([name, value]) => html`<div><dt>${name}</dt><dd>${value}</dd></div>`)}</dl></section>${mailBox(d.mail)}${heldBox(d.held)}${usersBox(d)}`;
const depositsBox = ({ deposits }) => html`<section class="panel"><h2>طلبات الإيداع</h2>
  <div class="filters swipe" role="group" aria-label="تصفية الحالة">${DEPOSIT_FILTERS.map(([id, name]) => html`<button data-action="deposit-filter" data-status="${id}" aria-pressed="${depositStatus === id}">${name}</button>`)}
    <button data-action="deposit-sort">${depositOldest ? 'الأقدم أولًا' : 'الأحدث أولًا'}</button></div>
  <form class="inline-form" data-kind="deposit" role="search"><div class="field"><label for="f-dq">ابحث باللاعب أو المعرّف أو RIP أو الطريقة</label><input id="f-dq" name="q" type="search" dir="auto" value="${depositQuery}"></div><button class="btn">بحث</button></form>
  ${deposits.length
  ? html`<p class="lead">اقبل الطلب بعد التأكد من الوصل ليُضاف الرصيد إلى حساب اللاعب، أو ارفضه مع ذكر السبب.</p>
    <div class="table-wrap"><table class="deposits-table"><thead><tr><th>اللاعب</th><th>الطريقة</th><th>المبلغ</th><th>المبلغ المضاف</th><th>رقم RIP</th><th>معرّف المعاملة</th><th>التاريخ</th><th>الحالة</th><th>المراجعة</th><th></th></tr></thead>
    <tbody>${deposits.map((d) => html`<tr class="deposit-row"><td data-label="اللاعب"><bdi>${d.username}</bdi> <small class="muted">#${d.user_id}</small></td>
      <td data-label="الطريقة"><bdi>${d.method}</bdi></td><td data-label="المبلغ"><bdi dir="ltr">${points(d.amount)} ${CURRENCIES[d.currency].label}</bdi></td>
      <td data-label="المبلغ المضاف"><bdi dir="ltr">${money(creditOf(d))} ${DZD}</bdi>${d.bonus ? html`<br><small class="muted">مكافأة: ${money(d.bonus)} ${DZD}</small>` : ''}</td>
      <td data-label="رقم RIP"><bdi dir="ltr">${d.rip}</bdi></td><td data-label="معرّف المعاملة"><bdi dir="ltr">${d.txid}</bdi></td><td data-label="التاريخ">${when(d.created_at)}</td>
      <td data-label="الحالة"><span class="badge ${BADGE[d.status]}">${STATUS[d.status]}</span></td>
      <td data-label="المراجعة">${d.reviewed_at ? html`${when(d.reviewed_at)}${d.reviewed_by && html`<br><small class="muted">بواسطة <bdi>${d.reviewed_by}</bdi></small>`}${d.review_note && html`<br><small class="muted">السبب: <span dir="auto">${d.review_note}</span></small>`}` : '–'}</td>
      <td class="row-actions deposit-actions">${d.status === 'pending' && html`<button class="btn primary" data-action="deposit-review" data-id="${d.id}" data-approve="1">قبول</button><button class="btn" data-action="deposit-review" data-id="${d.id}">رفض</button>`}
        <button class="btn" data-action="deposit-receipt" data-id="${d.id}">${receipts.has(d.id) ? 'إخفاء الوصل' : 'عرض الوصل'}</button></td></tr>
      ${receipts.has(d.id) && html`<tr class="receipt-row"><td colspan="10"><img class="receipt" src="${receipts.get(d.id)}" alt="صورة الوصل"></td></tr>`}`)}</tbody></table></div>`
  : html`<p class="empty">${depositStatus || depositQuery ? 'لا يوجد طلب بهذه الخصائص.' : 'لا توجد طلبات إيداع بعد.'}</p>`}</section>`;
const withdrawalsBox = ({ withdrawals }) => html`<section class="panel"><h2>طلبات السحب</h2>
  <div class="filters swipe" role="group" aria-label="تصفية الحالة">${WITHDRAW_FILTERS.map(([id, name]) => html`<button data-action="withdrawal-filter" data-status="${id}" aria-pressed="${withdrawStatus === id}">${name}</button>`)}
    <button data-action="withdrawal-sort">${withdrawOldest ? 'الأقدم أولًا' : 'الأحدث أولًا'}</button></div>
  <form class="inline-form" data-kind="withdraw" role="search"><div class="field"><label for="f-wq">ابحث باللاعب أو الحساب</label><input id="f-wq" name="q" type="search" dir="auto" value="${withdrawQuery}"></div><button class="btn">بحث</button></form>
  ${withdrawals.length
  ? html`<p class="lead">نفّذ السحب يدويًا (حوّل المبلغ) ثم اقبل الطلب، أو ارفضه لإرجاع المبلغ إلى الرصيد.</p>
    <div class="table-wrap"><table class="deposits-table"><thead><tr><th>اللاعب</th><th>المبلغ</th><th>الطريقة</th><th>الحساب</th><th>الحالة</th><th>التاريخ</th><th>المراجعة</th><th></th></tr></thead>
    <tbody>${withdrawals.map((w) => html`<tr class="deposit-row"><td data-label="اللاعب"><bdi>${w.username}</bdi> <small class="muted">#${w.user_id}</small></td>
      <td data-label="المبلغ"><bdi dir="ltr">${money(w.amount)} ${DZD}</bdi></td>
      <td data-label="الطريقة"><bdi>${w.method}</bdi></td>
      <td data-label="الحساب"><bdi dir="ltr">${w.account}</bdi></td>
      <td data-label="الحالة"><span class="badge ${WBADGE[w.status]}">${WSTATUS[w.status]}</span></td>
      <td data-label="التاريخ">${when(w.created_at)}</td>
      <td data-label="المراجعة">${w.reviewed_at ? html`${when(w.reviewed_at)}${w.reviewed_by && html`<br><small class="muted">بواسطة <bdi>${w.reviewed_by}</bdi></small>`}${w.review_note && html`<br><small class="muted">السبب: <span dir="auto">${w.review_note}</span></small>`}` : '–'}</td>
      <td class="row-actions deposit-actions">${w.status === 'pending' && html`<button class="btn primary" data-action="withdrawal-review" data-id="${w.id}" data-approve="1">تنفيذ</button><button class="btn" data-action="withdrawal-review" data-id="${w.id}">رفض</button>`}</td></tr>`)}</tbody></table></div>`
  : html`<p class="empty">${withdrawStatus || withdrawQuery ? 'لا يوجد طلب بهذه الخصائص.' : 'لا توجد طلبات سحب بعد.'}</p>`}</section>`;

const waiting = (d) => d.tickets.filter((t) => !t.reply).length;
const count = (d, id) => (id === 'support' && waiting(d) > 0 ? ` (${waiting(d)})` : '')
  + (id === 'deposits' && d.counts.pendingDeposits > 0 ? ` (${d.counts.pendingDeposits})` : '')
  + (id === 'withdrawals' && d.counts.pendingWithdrawals > 0 ? ` (${d.counts.pendingWithdrawals})` : '');

const chickenBox = (d) => {
  const c = d.config || {};
  const s = d.stats || {};
  return html`<section class="panel">
    <h2>إعدادات تشيكن رود</h2>
    ${form('chicken-config', 'التكوين', [
      input('rtp', 'العائد النظري RTP (0.8-0.999)', c.rtp ?? 0.98, html`type="number" step="0.001" min="0.8" max="0.999"`),
      input('lanes', 'عدد الطرق', c.lanes ?? 15, html`type="number" min="5" max="30" step="1"`),
      input('chanceMin', 'أقل نسبة اصطدام %', c.chanceMin ?? 5, html`type="number" min="1" max="49" step="1"`),
      input('chanceMax', 'أعلى نسبة اصطدام %', c.chanceMax ?? 50, html`type="number" min="2" max="90" step="1"`),
      html`<h3>نسبة الاصطدام لكل مستوى %</h3>`,
      input('easy', 'سهل', c.difficulties?.easy ?? 12, html`type="number" min="1" max="90" step="1"`),
      input('medium', 'متوسط', c.difficulties?.medium ?? 20, html`type="number" min="1" max="90" step="1"`),
      input('hard', 'صعب', c.difficulties?.hard ?? 32, html`type="number" min="1" max="90" step="1"`),
      input('custom', 'احترافي (افتراضي)', c.difficulties?.custom ?? 15, html`type="number" min="1" max="90" step="1"`),
    ], 'حفظ التكوين')}
  </section>
  <section class="panel">
    <h2>إحصائيات</h2>
    <dl class="stats">${[
      ['الجولات', s.rounds ?? 0],
      ['مجموع الرهانات', html`${money(s.wagered ?? 0)} ${DZD}`],
      ['مجموع الأرباح', html`${money(s.paid ?? 0)} ${DZD}`],
      ['ربح المنزل', html`${money(s.house ?? 0)} ${DZD}`],
      ['هامش المنزل', `${s.houseEdge ?? 0}%`],
    ].map(([name, value]) => html`<div><dt>${name}</dt><dd>${value}</dd></div>`)}</dl>
    ${s.byDifficulty?.length ? html`<div class="table-wrap"><table><thead><tr><th>المستوى</th><th>الجولات</th><th>الرهانات</th><th>الأرباح</th><th>ربح المنزل</th></tr></thead>
      <tbody>${s.byDifficulty.map((r) => html`<tr><td>${r.name ?? r.difficulty}</td><td>${r.rounds}</td><td>${money(r.wagered)} ${DZD}</td><td>${money(r.paid)} ${DZD}</td><td>${money(r.house)} ${DZD}</td></tr>`)}</tbody></table></div>` : html`<p class="empty">لا توجد جولات بعد.</p>`}
  </section>
  ${s.recent?.length ? html`<section class="panel"><h2>آخر الجولات</h2>
    <div class="table-wrap"><table><thead><tr><th>#</th><th>اللاعب</th><th>المستوى</th><th>الرهان</th><th>الربح</th><th>النتيجة</th><th>التاريخ</th></tr></thead>
      <tbody>${s.recent.map((r) => html`<tr><td>${r.id}</td><td><bdi>${r.username}</bdi></td><td>${(r.outcome && r.outcome.difficulty) || '–'}</td><td>${money(r.stake)} ${DZD}</td><td>${money(r.payout)} ${DZD}</td><td>${(r.outcome && r.outcome.result) || '–'}</td><td>${when(r.createdAt)}</td></tr>`)}</tbody></table></div></section>` : ''}`;
};
const views = {
  users: (d) => usersTab(d),
  deposits: (d) => depositsBox(d),
  withdrawals: (d) => withdrawalsBox(d),
  content: (d) => panels.content(d),
  messages: (d) => panels.messages(d),
  support: (d) => panels.support(d),
  promos: (d) => panels.promos(d),
  chicken: (d) => chickenBox(d),
};

function view(tab, d) {
  return html`<nav class="admin-tabs swipe" aria-label="أقسام الإدارة">${TABS.map(([id, file, name]) => html`<a href="${file}" ${id === tab && html`aria-current="page"`}>${name}${count(d, id)}</a>`)}</nav>${views[tab](d)}`;
}

/** Draws one admin tab; the bottom navigation keeps highlighting «القائمة». */
export function showAdmin(which) {
  const tab = TABS.find(([, file]) => file === `${PAGE}.html`)?.[0] ?? which;
  start({
    auth: 'user',
    parent: 'menu',
    async load() {
      const depositParams = `status=${encodeURIComponent(depositStatus)}&q=${encodeURIComponent(depositQuery)}&sort=${depositOldest ? 'oldest' : 'newest'}`;
      const withdrawParams = `status=${encodeURIComponent(withdrawStatus)}&q=${encodeURIComponent(withdrawQuery)}&sort=${withdrawOldest ? 'oldest' : 'newest'}`;
      const [overview, list, content, depositList, withdrawList, chicken] = await Promise.all([api('admin/overview'), api(`admin/users?q=${encodeURIComponent(search)}&page=${page}`), api('admin/content'), api(`admin/deposits?${depositParams}`), api(`admin/withdrawals?${withdrawParams}`), api('admin/chicken-road')]);
      return { ...overview, ...list, ...content, ...depositList, ...withdrawList, ...chicken };
    },
    render: (d) => view(tab, d),
    async submit(form) {
      if (form.dataset.form) {
        await saveContent(form);
        return reload();
      }
      if (form.dataset.kind === 'deposit') {
        depositQuery = form.q.value.trim();
        await reload();
        return;
      }
      if (form.dataset.kind === 'withdraw') {
        withdrawQuery = form.q.value.trim();
        await reload();
        return;
      }
      search = form.q.value.trim();
      page = 0;
      await reload();
    },
    actions: {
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
      async 'deposit-filter'(el) {
        depositStatus = el.dataset.status;
        await reload();
      },
      async 'deposit-sort'() {
        depositOldest = !depositOldest;
        await reload();
      },
      async 'deposit-review'(el) {
        const approve = el.dataset.approve === '1';
        let note = '';
        if (approve) {
          if (!confirm('قبول الطلب وإضافة المبلغ إلى رصيد اللاعب؟')) return;
        } else {
          const answer = prompt('سبب الرفض (سيظهر للاعب):');
          if (answer === null) return;
          note = answer.trim();
          if (!note) return toast('اكتب سبب الرفض', 'bad');
        }
        el.disabled = true;
        try {
          const { points: added, bonus = 0 } = await api(`admin/deposits/${el.dataset.id}`, { approve, note });
          toast(approve ? `قُبل الطلب وأُضيف ${money(added)} ${DZD}${bonus ? ` ومكافأة ${money(bonus)} ${DZD}` : ''}` : 'رُفض الطلب', 'good');
        } finally {
          await reload();
        }
      },
      'ticket-preset'(el) {
        const area = el.closest('form').querySelector('[name=reply]');
        area.value = el.dataset.text;
        area.focus();
      },
      async 'deposit-receipt'(el) {
        const id = Number(el.dataset.id);
        if (receipts.has(id)) {
          receipts.delete(id);
          return draw();
        }
        el.disabled = true;
        try {
          receipts.set(id, (await api(`admin/deposits/${id}/receipt`)).receipt);
        } finally {
          el.disabled = false;
        }
        draw();
      },
      async block(el) {
        const blocked = el.dataset.blocked === '1';
        if (blocked && !confirm(`إيقاف حساب ${el.dataset.name}؟ سيخرج من كل أجهزته ولن يستطيع الدخول.`)) return;
        await api(`admin/users/${el.dataset.id}`, { blocked });
        toast(blocked ? 'أُوقف الحساب' : 'أُلغي الإيقاف', 'good');
        await reload();
      },
      async 'withdrawal-filter'(el) {
        withdrawStatus = el.dataset.status;
        await reload();
      },
      async 'withdrawal-sort'() {
        withdrawOldest = !withdrawOldest;
        await reload();
      },
      async 'withdrawal-pay'(el) {
        if (!confirm('تأكيد دفع هذا الطلب (حوّل المبلغ يدويًا)؟')) return;
        el.disabled = true;
        try {
          await api(`admin/withdrawals/${el.dataset.id}/pay`, {});
          toast('سُجل دفع الطلب', 'good');
        } finally {
          await reload();
        }
      },
      async 'withdrawal-review'(el) {
        const approve = el.dataset.approve === '1';
        let note = '';
        if (approve) {
          if (!confirm('تأكيد تنفيذ السحب؟ (حوّل المبلغ إلى اللاعب يدويًا)')) return;
        } else {
          const answer = prompt('سبب الرفض (سيظهر للاعب):');
          if (answer === null) return;
          note = answer.trim();
          if (!note) return toast('اكتب سبب الرفض', 'bad');
        }
        el.disabled = true;
        try {
          await api(`admin/withdrawals/${el.dataset.id}`, { approve, note });
          toast(approve ? 'نُفّذ طلب السحب' : 'رُفض طلب السحب وأُعيد المبلغ', 'good');
        } finally {
          await reload();
        }
      },
      async turn(el) {
        page += Number(el.dataset.by);
        await reload();
      },
    },
  });
}
