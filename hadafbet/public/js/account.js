import { $, DEMO, REMOTE, html, pathOf, percent, points, shortDate, store } from './util.js';
import { marketName, selectionName } from './state.js';

const INVITE_MS = 30 * 86_400_000;
/** Remembers an invite code so it survives browsing before signup. */
export function rememberInvite(code) {
  if (/^[A-Za-z0-9]{4,12}$/.test(code ?? '')) store.write('hb_ref', { code: code.toUpperCase(), at: Date.now() });
}
function inviteCode() {
  const saved = store.read('hb_ref', null);
  return saved && Date.now() - saved.at < INVITE_MS ? saved.code : '';
}

const field = (name, label, attrs, hint) => html`<div class="field"><label for="f-${name}">${label}</label>
  <input id="f-${name}" name="${name}" ${attrs} aria-describedby="e-${name}"><small id="e-${name}">${hint}</small></div>`;

const closedView = () => html`<section class="auth panel"><h1>الحسابات غير متاحة بعد</h1>
  <p>هذه نسخة عرض للموقع. التسجيل والتوقعات والألعاب ونظام الإحالة تُفتح عند تشغيل الخادم.</p><br>
  <a class="btn primary wide" href="/live">شاهد المباريات المباشرة</a></section>`;

export const loginView = () => (DEMO ? closedView() : html`<section class="auth panel"><h1>تسجيل الدخول</h1>
  <form data-form="login" novalidate>
    ${field('identity', 'اسم المستخدم أو البريد', html`autocomplete="username" dir="ltr" required`)}
    ${field('password', 'كلمة المرور', html`type="password" autocomplete="current-password" dir="ltr" required`)}
    <p class="form-error" role="alert"></p>
    <button class="btn primary wide">دخول</button></form>
  <p>ليس لديك حساب؟ <a href="/register">أنشئ حسابًا</a></p></section>`);

export const registerView = () => (DEMO ? closedView() : html`<section class="auth panel"><h1>إنشاء حساب</h1>
  <p class="lead">تبدأ بـ 10,000 نقطة افتراضية، و500 إضافية مع رمز دعوة.</p>
  <form data-form="register" novalidate>
    ${field('username', 'اسم المستخدم', html`autocomplete="username" dir="ltr" maxlength="20" required`, 'حروف لاتينية وأرقام، 3 على الأقل')}
    ${field('email', 'البريد الإلكتروني', html`type="email" autocomplete="email" dir="ltr" required`)}
    ${field('password', 'كلمة المرور', html`type="password" autocomplete="new-password" dir="ltr" minlength="8" required`, '8 أحرف على الأقل')}
    ${field('referralCode', 'رمز الدعوة (اختياري)', html`dir="ltr" maxlength="12" autocomplete="off" value="${inviteCode()}"`)}
    <div class="field"><label class="check"><input type="checkbox" name="adult" id="f-adult" aria-describedby="e-adult"> عمري 18 سنة أو أكثر</label><small id="e-adult"></small></div>
    <p class="form-error" role="alert"></p>
    <button class="btn primary wide">إنشاء الحساب</button></form>
  <p>لديك حساب؟ <a href="/login">سجّل الدخول</a></p></section>`);

const STATUS = { open: 'قيد الانتظار', won: 'رابح', lost: 'خاسر', void: 'مُلغى' };
const TX = {
  welcome: 'رصيد الترحيب', invitee_bonus: 'مكافأة رمز الدعوة', refill: 'تعبئة مجانية', bet: 'توقع', bet_win: 'ربح توقع', bet_void: 'إرجاع توقع',
  game: 'لعبة', game_win: 'ربح لعبة', referral_claim: 'تحويل أرباح الإحالة',
};

function betCard(b) {
  const open = b.status === 'open';
  return html`<article class="panel bet">
    <header><strong>${b.selections.length > 1 ? `قسيمة مجمعة (${b.selections.length})` : 'توقع فردي'}</strong>
      <span class="muted">رقم ${b.id} · <bdi>${shortDate(b.created_at)}</bdi></span><span class="badge ${b.status}">${STATUS[b.status]}</span></header>
    <ul>${b.selections.map((s) => html`<li><a href="/match/${s.match_id}">${s.home} - ${s.away}</a>
      <span class="muted">${marketName(s.market, s.sport)}: ${selectionName(s.market, s.selection, s.line, s)}</span>
      <span class="mini-score">${s.home_score !== null && `${s.home_score} - ${s.away_score}`}</span>
      <b>${s.odds.toFixed(2)}</b>${b.selections.length > 1 && html`<span class="badge ${s.result}">${STATUS[s.result]}</span>`}</li>`)}</ul>
    <footer><span>المبلغ <b>${points(b.stake)}</b></span><span>السعر <b>${b.odds.toFixed(2)}</b></span>
      <span>${open ? 'العائد المحتمل' : 'العائد'} <b>${points(open ? Math.floor(b.stake * b.odds + 1e-6) : b.payout)}</b></span></footer></article>`;
}

export const betsView = ({ bets }) => html`<h1>توقعاتي</h1>
  ${bets.length ? bets.map(betCard) : html`<p class="empty">لم تسجّل أي توقع بعد. <a href="/">تصفح مباريات اليوم</a></p>`}`;

export const walletView = ({ transactions }, user) => html`<h1>المحفظة</h1>
  <section class="panel wallet-top"><div><span class="muted">الرصيد</span><strong class="big">${points(user.balance)}</strong><span class="muted">نقطة افتراضية بلا قيمة مالية</span></div>
    ${user.balance < 10_000 && html`<button class="btn primary" data-action="refill">تعبئة مجانية حتى 1,000</button>`}</section>
  <section class="panel"><h2>آخر العمليات</h2><div class="table-wrap"><table><thead><tr><th>العملية</th><th>المبلغ</th><th>الرصيد بعدها</th><th>الوقت</th></tr></thead>
    <tbody>${transactions.map((t) => html`<tr><td>${TX[t.type] ?? t.type}</td><td class="${t.amount > 0 ? 'plus' : ''}"><bdi dir="ltr">${t.amount > 0 && '+'}${points(t.amount)}</bdi></td><td>${points(t.balance_after)}</td><td><bdi dir="ltr">${shortDate(t.created_at)}</bdi></td></tr>`)}</tbody></table></div></section>`;

const REF_STATUS = { pending: 'لم يتأهل بعد', qualified: 'مؤهل', review: 'قيد المراجعة' };
const KIND = { bet: 'عمولة توقع', game: 'عمولة لعبة', signup: 'مكافأة صديق', tier: 'مكافأة مستوى' };
const LEVELS = ['أصدقاؤك مباشرة', 'أصدقاء أصدقائك', 'الدرجة الثالثة'];

function inviteBox(d) {
  // A static host answers unknown paths with 404, so its invite link points at the home page.
  const link = location.origin + (REMOTE ? `${pathOf('/')}?ref=${d.code}` : pathOf(`/r/${d.code}`));
  const text = encodeURIComponent('انضم إليّ في هدف بت وخذ 500 نقطة إضافية');
  const url = encodeURIComponent(link);
  return html`<section class="invite">
    <div><h2>ادعُ أصدقاءك واربح من نشاطهم</h2>
      <p>صديقك يأخذ ${points(d.rules.inviteeBonus)} نقطة عند التسجيل. وأنت تأخذ ${points(d.rules.referrerBonus)} عندما يصل مجموع لعبه إلى ${points(d.rules.qualifyWager)}، ثم عمولة على كل توقع يُحسم.</p></div>
    <div class="invite-link"><input id="ref-link" readonly dir="ltr" value="${link}" aria-label="رابط الدعوة"><button class="btn accent" data-action="copy" data-copy="${link}">نسخ الرابط</button></div>
    <p class="share"><span>الرمز: <button class="code" data-action="copy" data-copy="${d.code}" title="نسخ الرمز">${d.code}</button></span>
      <a href="https://wa.me/?text=${text}%20${url}" target="_blank" rel="noopener">واتساب</a>
      <a href="https://t.me/share/url?url=${url}&text=${text}" target="_blank" rel="noopener">تيليغرام</a>
      <a href="https://www.facebook.com/sharer/sharer.php?u=${url}" target="_blank" rel="noopener">فيسبوك</a></p>
  </section>`;
}

function tierBox({ tier, next, tiers, qualified }) {
  const progress = next ? Math.min(100, ((qualified - tier.from) / (next.from - tier.from)) * 100) : 100;
  return html`<section class="panel"><h2>مستواك: ${tier.name}</h2>
    <div class="progress"><i style="width:${progress}%"></i></div>
    <p>${next ? `الأصدقاء المؤهلون: ${qualified} من ${next.from} للمستوى ${next.name}، ومكافأته ${points(next.reward)} نقطة.` : 'وصلت إلى أعلى مستوى.'}</p>
    <ul class="tiers">${tiers.map((t) => html`<li class="${t.key === tier.key ? 'now' : ''}"><strong>${t.name}</strong><span>من ${t.from} مؤهل</span><b>${percent(t.rate)}</b></li>`)}</ul></section>`;
}

export function referralsView(d) {
  const most = Math.max(d.clicks, d.signups, 1);
  const short = d.available < d.rules.minClaim;
  return html`<h1>برنامج الإحالة</h1>${inviteBox(d)}
  <div class="ref-grid">
    <section class="panel claim"><h2>أرباحك</h2><strong class="big">${points(d.available)}</strong><span class="muted">نقطة جاهزة للتحويل. مجموع ما ربحته ${points(d.total)}</span>
      <button class="btn primary wide" data-action="claim" ${short && html`disabled`}>تحويل إلى المحفظة</button>
      ${short && html`<small class="muted">أقل مبلغ للتحويل ${points(d.rules.minClaim)} نقطة</small>`}</section>
    <section class="panel"><h2>نتائج رابطك</h2>
      <ol class="funnel">${[['زيارات الرابط', d.clicks], ['حسابات مسجلة', d.signups], ['أصدقاء مؤهلون', d.qualified]].map(([name, n]) => html`<li>
        <span>${name}</span><b>${n}</b><i style="width:${(n / most) * 100}%"></i></li>`)}</ol></section>
  </div>
  ${tierBox(d)}
  <section class="panel"><h2>شبكتك</h2><div class="table-wrap"><table><thead><tr><th>الدرجة</th><th>الأعضاء</th><th>عمولتك</th><th>ربحت</th></tr></thead>
    <tbody>${d.levels.map((l) => html`<tr><td>${LEVELS[l.level - 1]}</td><td>${l.members}</td><td>${percent(l.rate)}</td><td>${points(l.earned)}</td></tr>`)}</tbody></table></div></section>
  <section class="panel"><h2>أصدقاؤك</h2>${d.members.length ? html`<div class="table-wrap"><table><thead><tr><th>الاسم</th><th>الحالة</th><th>مجموع اللعب</th><th>ربحت منه</th></tr></thead>
    <tbody>${d.members.map((m) => html`<tr><td><bdi>${m.username}</bdi></td><td><span class="badge ${m.status}">${REF_STATUS[m.status]}</span></td><td>${points(m.wagered)}</td><td>${points(m.earned)}</td></tr>`)}</tbody></table></div>`
    : html`<p class="empty">لم ينضم أحد عبر رابطك بعد. أرسله إلى أول صديق.</p>`}</section>
  <div class="ref-grid">
    <section class="panel"><h2>آخر الأرباح</h2>${d.recent.length ? html`<ul class="feed">${d.recent.map((c) => html`<li><span>${KIND[c.kind]}${c.username && html` · <bdi>${c.username}</bdi>`}</span><b dir="ltr">+${points(c.amount)}</b></li>`)}</ul>` : html`<p class="empty">تظهر هنا كل عمولة فور احتسابها.</p>`}</section>
    <section class="panel"><h2>أفضل الداعين</h2>${d.leaders.length ? html`<ol class="feed">${d.leaders.map((l) => html`<li class="${l.me ? 'me' : ''}"><span><bdi>${l.name}</bdi>${l.me && ' (أنت)'}</span><b>${l.count}</b></li>`)}</ol>` : html`<p class="empty">لا يوجد أصدقاء مؤهلون بعد. كن الأول.</p>`}</section>
  </div>
  ${d.canCustomize && html`<form class="panel inline-form" data-form="code"><div class="field"><label for="f-code">خصّص رمزك (مرة واحدة، ويتوقف الرابط القديم)</label><input id="f-code" name="code" dir="ltr" maxlength="12" placeholder="${d.code}" required></div><button class="btn">حفظ الرمز</button></form>`}`;
}

/** Shows an error beside its field, or above the button; null clears both. */
export function showFormError(form, error) {
  const general = $('.form-error', form);
  if (general) general.textContent = '';
  for (const el of form.querySelectorAll('[aria-invalid]')) el.removeAttribute('aria-invalid');
  for (const el of form.querySelectorAll('small.bad')) { el.classList.remove('bad'); el.textContent = el.dataset.hint; }
  if (!error) return;
  const input = error.data?.field && $(`#f-${error.data.field}`, form);
  if (!input) { general.textContent = error.message; return; }
  const hint = $(`#e-${error.data.field}`, form);
  hint.dataset.hint ??= hint.textContent;
  hint.textContent = error.message;
  hint.classList.add('bad');
  input.setAttribute('aria-invalid', 'true');
  input.focus();
}
