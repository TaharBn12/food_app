import { $, DEMO, DZD, REMOTE, api, html, money, percent, toast } from '../util.js';
import { reload, setBalance, start } from '../shell.js';

const REF_STATUS = { pending: 'لم يتأهل بعد', qualified: 'مؤهل', review: 'قيد المراجعة' };
const KIND = { bet: 'عمولة توقع', game: 'عمولة لعبة', signup: 'مكافأة صديق', tier: 'مكافأة مستوى' };
const LEVELS = ['أصدقاؤك مباشرة', 'أصدقاء أصدقائك', 'الدرجة الثالثة'];

function inviteBox(d) {
  const link = new URL(REMOTE || DEMO ? `register.html?ref=${d.code}` : `r/${d.code}`, location.href).href;
  const text = encodeURIComponent('انضم إليّ في هدف بت وخذ 500 د.ج إضافية');
  const url = encodeURIComponent(link);
  return html`<section class="invite">
    <div><h2>ادعُ أصدقاءك واربح من نشاطهم</h2>
      <p>صديقك يأخذ ${money(d.rules.inviteeBonus)} ${DZD} عند التسجيل. وأنت تأخذ ${money(d.rules.referrerBonus)} ${DZD} عندما يصل مجموع لعبه إلى ${money(d.rules.qualifyWager)} ${DZD}${d.rules.confirmEmail && ' ويؤكد بريده'}، ثم عمولة على كل توقع يُحسم.</p></div>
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
    <p>${next ? `الأصدقاء المؤهلون: ${qualified} من ${next.from} للمستوى ${next.name}، ومكافأته ${money(next.reward)} ${DZD}.` : 'وصلت إلى أعلى مستوى.'}</p>
    <ul class="tiers">${tiers.map((t) => html`<li class="${t.key === tier.key ? 'now' : ''}"><strong>${t.name}</strong><span>من ${t.from} مؤهل</span><b>${percent(t.rate)}</b></li>`)}</ul></section>`;
}

function view(d) {
  const most = Math.max(d.clicks, d.signups, 1);
  const short = d.available < d.rules.minClaim;
  return html`${DEMO && html`<p class="note">الإحالة تحتاج الخادم: رمزك ورابطك هنا تجريبيان، ولن تُحسب الدعوات قبل تشغيله.</p>`}${inviteBox(d)}
  <div class="ref-grid">
    <section class="panel claim"><h2>أرباحك</h2><strong class="big">${money(d.available)} ${DZD}</strong><span class="muted">جاهزة للتحويل. مجموع ما ربحته ${money(d.total)} ${DZD}</span>
      <button class="btn primary wide" data-action="claim" ${short && html`disabled`}>تحويل إلى المحفظة</button>
      ${short && html`<small class="muted">أقل مبلغ للتحويل ${money(d.rules.minClaim)} ${DZD}</small>`}</section>
    <section class="panel"><h2>نتائج رابطك</h2>
      <ol class="funnel">${[['زيارات الرابط', d.clicks], ['حسابات مسجلة', d.signups], ['أصدقاء مؤهلون', d.qualified]].map(([name, n]) => html`<li>
        <span>${name}</span><b>${n}</b><i style="width:${(n / most) * 100}%"></i></li>`)}</ol></section>
  </div>
  ${tierBox(d)}
  <section class="panel"><h2>شبكتك</h2><div class="table-wrap"><table><thead><tr><th>الدرجة</th><th>الأعضاء</th><th>عمولتك</th><th>ربحت</th></tr></thead>
    <tbody>${d.levels.map((l) => html`<tr><td>${LEVELS[l.level - 1]}</td><td>${l.members}</td><td>${percent(l.rate)}</td><td>${money(l.earned)} ${DZD}</td></tr>`)}</tbody></table></div></section>
  <section class="panel"><h2>أصدقاؤك</h2>${d.members.length ? html`<div class="table-wrap"><table><thead><tr><th>الاسم</th><th>الحالة</th><th>مجموع اللعب</th><th>ربحت منه</th></tr></thead>
    <tbody>${d.members.map((m) => html`<tr><td><bdi>${m.username}</bdi></td><td><span class="badge ${m.status}">${REF_STATUS[m.status]}</span></td><td>${money(m.wagered)} ${DZD}</td><td>${money(m.earned)} ${DZD}</td></tr>`)}</tbody></table></div>`
    : html`<p class="empty">لم ينضم أحد عبر رابطك بعد. أرسله إلى أول صديق.</p>`}</section>
  <div class="ref-grid">
    <section class="panel"><h2>آخر الأرباح</h2>${d.recent.length ? html`<ul class="feed">${d.recent.map((c) => html`<li><span>${KIND[c.kind]}${c.username && html` · <bdi>${c.username}</bdi>`}</span><b dir="ltr">+${money(c.amount)} ${DZD}</b></li>`)}</ul>` : html`<p class="empty">تظهر هنا كل عمولة فور احتسابها.</p>`}</section>
    <section class="panel"><h2>أفضل الداعين</h2>${d.leaders.length ? html`<ol class="feed">${d.leaders.map((l) => html`<li class="${l.me ? 'me' : ''}"><span><bdi>${l.name}</bdi>${l.me && ' (أنت)'}</span><b>${l.count}</b></li>`)}</ol>` : html`<p class="empty">لا يوجد أصدقاء مؤهلون بعد. كن الأول.</p>`}</section>
  </div>
  ${d.canCustomize && html`<form class="panel inline-form" data-form="code"><div class="field"><label for="f-code">خصّص رمزك (مرة واحدة، ويتوقف الرابط القديم)</label><input id="f-code" name="code" dir="ltr" maxlength="12" placeholder="${d.code}" aria-describedby="e-code" required><small id="e-code"></small></div><button class="btn">حفظ الرمز</button></form>`}`;
}

start({
  auth: 'user',
  load: () => api('referrals'),
  render: view,
  async submit(form) {
    await api('referrals/code', { code: form.code.value });
    toast('حُفظ رمزك الجديد', 'good');
    await reload();
  },
  actions: {
    async claim() {
      const { amount, balance } = await api('referrals/claim', {});
      setBalance(balance);
      toast(`حُوّلت ${money(amount)} ${DZD} إلى محفظتك`, 'good');
      await reload();
    },
    async copy(el) {
      try {
        await navigator.clipboard.writeText(el.dataset.copy);
        toast('تم النسخ', 'good');
      } catch {
        $('#ref-link').select();
        toast('المتصفح منع النسخ. الرابط محدد، انسخه يدويًا');
      }
    },
  },
});
