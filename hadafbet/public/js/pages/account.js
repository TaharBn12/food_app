import { api, html, toast } from '../util.js';
import { state } from '../state.js';
import { loadState, reload, renderChrome, start } from '../shell.js';

const field = (name, label, type, autocomplete, hint = '') => html`<div class="field"><label for="f-${name}">${label}</label>
  <input id="f-${name}" name="${name}" type="${type}" autocomplete="${autocomplete}" required dir="ltr" aria-describedby="e-${name}"><small id="e-${name}">${hint}</small></div>`;
const form = (name, title, button, fields) => html`<form class="panel" data-form="${name}" method="post" novalidate><h2>${title}</h2>${fields}
  <p class="form-error" role="alert"></p><button class="btn primary">${button}</button></form>`;

function view(user) {
  return html`<section class="panel"><h2><bdi>${user.username}</bdi></h2>
      <p><bdi>${user.email}</bdi> <span class="badge ${user.verified ? 'won' : 'pending'}">${user.verified ? 'مؤكد' : 'غير مؤكد'}</span></p>
      ${!user.verified && (state.mail
        ? html`<p class="lead">أكّد بريدك لتستطيع تحويل أرباح الإحالة واستعادة حسابك إن نسيت كلمة المرور.</p><button class="btn primary" data-action="resend">أرسل رابط التأكيد</button>`
        : html`<p class="muted">إرسال البريد غير مفعّل في الموقع بعد.</p>`)}</section>
  <div class="ref-grid">
    ${form('password', 'تغيير كلمة المرور', 'حفظ كلمة المرور', [
      field('current', 'كلمة المرور الحالية', 'password', 'current-password'),
      field('password', 'كلمة المرور الجديدة', 'password', 'new-password', '8 أحرف على الأقل')])}
    ${form('email', 'تغيير البريد', 'حفظ البريد', [
      field('email', 'البريد الجديد', 'email', 'email'),
      field('emailPassword', 'كلمة المرور الحالية', 'password', 'current-password')])}
  </div>
  <button class="btn" data-action="logout">خروج</button>`;
}

const MESSAGES = {
  password: () => 'تغيّرت كلمة مرورك، وخرج حسابك من الأجهزة الأخرى',
  email: () => (state.mail ? 'حُفظ بريدك الجديد. افتح رسالة التأكيد' : 'حُفظ بريدك الجديد'),
};

start({
  auth: 'user',
  parent: 'menu',
  load: async () => state.user,
  render: view,
  async submit(el) {
    const kind = el.dataset.form;
    await api(`${kind}/change`, Object.fromEntries(new FormData(el)));
    await loadState();
    renderChrome();
    await reload();
    toast(MESSAGES[kind](), 'good');
  },
  actions: {
    async resend(button) {
      button.disabled = true;
      try {
        await api('email/resend', {});
        toast('أرسلنا الرابط. إن لم يصل فابحث في الرسائل غير المرغوبة', 'good');
      } finally {
        button.disabled = false;
      }
    },
  },
});
