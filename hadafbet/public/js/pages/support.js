import { api, html, shortDate, toast } from '../util.js';
import { state } from '../state.js';
import { icon } from '../icons.js';
import { reload, start } from '../shell.js';

const FAQ = [
  ['كيف أرسل طلب إيداع؟', 'افتح صفحة الإيداع من الصفحة الرئيسية، اختر طريقة الدفع، أدخل المبلغ ورقم RIP ومعرّف المعاملة، ثم أرفق صورة الوصل وأرسل الطلب.'],
  ['كم يستغرق مراجعة الطلب؟', 'تراجع الإدارة الطلب بعد وصوله. تابع حالته في قسم «طلباتك»؛ عند القبول يُضاف المبلغ إلى رصيدك مباشرة.'],
  ['ما هي مكافأة أول إيداع؟', 'أول إيداع مقبول يمنح مكافأة 100% في حساب المكافأة المنفصل عن الرصيد الرئيسي. يُلعب رصيد المكافأة في قسيمة مجمعة من 3 مباريات، كل اختيار بسعر 1.4 أو أكثر، وعلى نتيجة المباراة أو الفرصة المزدوجة فقط. الأرباح تُضاف إلى الرصيد الرئيسي.'],
  ['لماذا لا يعمل معرّف المعاملة مرة ثانية؟', 'لكل عملية تحويل معرّف واحد يُستعمل مرة واحدة فقط. إذا أرسلته في طلب سابق فلا يمكن استعماله في طلب جديد.'],
  ['نسيت كلمة المرور أو لا أستطيع الدخول؟', 'استعمل رابط «نسيت كلمة المرور» في صفحة الدخول. إن بقيت المشكلة فأرسل لنا سؤالًا من النموذج أدناه.'],
];

function view({ tickets }) {
  const { email, telegram } = state.site.support;
  const channels = [
    email && { href: `mailto:${email}`, sign: 'mail', title: 'البريد الإلكتروني', note: email, action: 'إرسال بريد' },
    telegram && { href: `https://t.me/${telegram}`, sign: 'share', title: 'تيليغرام', note: `@${telegram}`, action: 'فتح المحادثة' },
  ].filter(Boolean);
  return html`<section class="support-hero">
      <span class="support-badge">${icon('support')} الدعم</span>
      <h2>مركز الدعم</h2>
      <p>نجيب على أسئلتك ونساعدك في الإيداع والحساب. ابدأ بالأسئلة الشائعة أو أرسل سؤالك مباشرة.</p>
      <div class="support-points">
        <span>${icon('wallet')} مساعدة في الإيداع</span>
        <span>${icon('clock')} متابعة الطلبات</span>
        <span>${icon('lock')} خصوصية وأمان</span>
      </div>
    </section>
    ${channels.length > 0 && html`<section class="panel"><h2>تواصل معنا مباشرة</h2>
      <div class="support-channels">${channels.map((c) => html`<a class="support-channel" href="${c.href}" ${c.href.startsWith('https:') && html`target="_blank" rel="noopener"`}>
        <span class="disc">${icon(c.sign)}</span><span><strong>${c.title}</strong><small><bdi>${c.note}</bdi></small></span><span class="support-action">${c.action}</span></a>`)}</div></section>`}
    <section class="panel"><h2>الأسئلة الشائعة</h2>
      <div class="faq">${FAQ.map(([question, answer]) => html`<details><summary>${question}</summary><p>${answer}</p></details>`)}</div>
    </section>
    ${state.user
      ? html`<section class="panel"><h2>أرسل سؤالًا</h2><p class="lead">اكتب مشكلتك بالتفصيل وسنرد عليك هنا في أقرب وقت.</p>
          <form novalidate><div class="field"><label for="f-body">سؤالك</label>
            <textarea id="f-body" name="body" maxlength="1000" rows="5" required aria-describedby="e-body" placeholder="اشرح مشكلتك هنا…"></textarea>
            <small id="e-body">حتى 1000 حرف</small></div>
            <p class="form-error" role="alert"></p>
            <button class="btn primary">إرسال إلى الدعم</button></form></section>
        <section class="support-tickets"><h2 class="section-title">محادثاتك${tickets.length ? ` (${tickets.length})` : ''}</h2>
          ${tickets.length
            ? tickets.map((t) => html`<article class="panel ticket"><header><time class="muted"><bdi dir="ltr">${shortDate(t.created_at)}</bdi></time>
                <span class="badge ${t.reply ? 'won' : 'pending'}">${t.reply ? 'تم الرد' : 'ينتظر الرد'}</span></header>
                <p class="ticket-msg" dir="auto">${t.body}</p>
                ${t.reply && html`<div class="ticket-reply"><b>${icon('support')} رد فريق الدعم</b>${t.replied_at && html`<small class="muted">رد في <bdi dir="ltr">${shortDate(t.replied_at)}</bdi></small>`}<p dir="auto">${t.reply}</p></div>`}</article>`)
            : html`<p class="empty box">لم ترسل أي سؤال بعد.</p>`}</section>`
      : html`<section class="panel support-login"><span class="disc">${icon('user')}</span>
          <div><h2>سجّل الدخول لإرسال سؤال</h2><p class="muted">نحفظ محادثاتك ونجيبك في الصفحة نفسها.</p></div>
          <a class="btn primary" href="login.html?next=support.html">تسجيل الدخول</a></section>`}`;
}

start({
  parent: 'menu',
  load: async () => (state.user ? api('support') : { tickets: [] }),
  render: view,
  async submit(form) {
    await api('support', { body: form.body.value });
    toast('أُرسل سؤالك. سنرد عليك هنا', 'good');
    await reload();
  },
});
