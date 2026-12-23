import { api, html, shortDate, toast } from '../util.js';
import { state } from '../state.js';
import { icon } from '../icons.js';
import { reload, start } from '../shell.js';

function view({ tickets }) {
  const { email, telegram } = state.site.support;
  return html`${(email || telegram) && html`<ul class="tiles joined">
      ${email && html`<li><a href="mailto:${email}"><span class="disc">${icon('mail')}</span><span><strong>البريد</strong><small><bdi>${email}</bdi></small></span></a></li>`}
      ${telegram && html`<li><a href="https://t.me/${telegram}" target="_blank" rel="noopener"><span class="disc">${icon('share')}</span><span><strong>تيليغرام</strong><small><bdi>@${telegram}</bdi></small></span></a></li>`}</ul>`}
    ${state.user
      ? html`<form class="panel" novalidate><h2>اسأل الإدارة</h2><div class="field"><label for="f-body">سؤالك</label><textarea id="f-body" name="body" maxlength="1000" rows="4" required aria-describedby="e-body"></textarea><small id="e-body"></small></div>
          <p class="form-error" role="alert"></p><button class="btn primary">إرسال</button></form>
        ${tickets.map((t) => html`<article class="panel message"><time class="muted"><bdi dir="ltr">${shortDate(t.created_at)}</bdi></time><p dir="auto">${t.body}</p>
          ${t.reply ? html`<p class="note" dir="auto"><b>الإدارة:</b> ${t.reply}</p>` : html`<span class="badge pending">ينتظر الرد</span>`}</article>`)}`
      : html`<p class="empty box"><a href="login.html?next=support.html">سجّل الدخول</a> لترسل سؤالك.</p>`}`;
}

start({
  parent: 'menu',
  load: async () => (state.user ? api('support') : { tickets: [] }),
  render: view,
  async submit(form) {
    await api('support', { body: form.body.value });
    toast('أُرسل سؤالك', 'good');
    await reload();
  },
});
