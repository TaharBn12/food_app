import { api, html, shortDate, toast } from '../util.js';
import { state } from '../state.js';
import { loadState, reload, renderChrome, start } from '../shell.js';

const field = (name, label, type, autocomplete, { hint = '', value = '', ltr = true, required = true } = {}) => html`<div class="field"><label for="f-${name}">${label}</label>
  <input id="f-${name}" name="${name}" type="${type}" autocomplete="${autocomplete}" value="${value}" ${required && html`required`} dir="${ltr ? 'ltr' : 'auto'}" aria-describedby="e-${name}"><small id="e-${name}">${hint}</small></div>`;
const form = (name, title, button, fields) => html`<form class="panel" id="${name}" data-form="${name}" method="post" novalidate><h2>${title}</h2>${fields}
  <p class="form-error" role="alert"></p><button class="btn primary">${button}</button></form>`;
const line = (label, value) => html`<li><span>${label}</span><b><bdi>${value || '–'}</bdi></b></li>`;

function view(user) {
  return html`<h2 class="day">الحساب</h2><ul class="info-rows">
      ${line('رقم الحساب', user.id)}${line('اسم المستخدم', user.username)}${line('البريد', user.email)}${line('الهاتف', user.phone)}
      ${line('تاريخ التسجيل', user.createdAt && shortDate(user.createdAt))}
      <li><span>حالة البريد</span><span class="badge ${user.verified ? 'won' : 'pending'}">${user.verified ? 'مؤكد' : 'غير مؤكد'}</span></li></ul>
    ${!user.verified && state.mail && html`<p class="note">أكّد بريدك لتستطيع استعادة حسابك وتحويل أرباح الإحالة. <button class="link" data-action="resend">أرسل رابط التأكيد</button></p>`}
    <h2 class="day">المعلومات الشخصية</h2>
    ${form('profile', 'بياناتك (اختيارية)', 'حفظ', [
      field('firstName', 'الاسم', 'text', 'given-name', { value: user.firstName, ltr: false }),
      field('lastName', 'اللقب', 'text', 'family-name', { value: user.lastName, ltr: false }),
      field('phone', 'الهاتف', 'tel', 'tel', { value: user.phone, hint: '10 أرقام ويبدأ بـ 05 أو 06 أو 07' }),
      field('city', 'المدينة', 'text', 'address-level2', { value: user.city, ltr: false })])}
    ${form('password', 'تغيير كلمة المرور', 'حفظ كلمة المرور', [
      field('current', 'كلمة المرور الحالية', 'password', 'current-password'),
      field('password', 'كلمة المرور الجديدة', 'password', 'new-password', { hint: '8 أحرف على الأقل' })])}
    ${form('email', 'تغيير البريد', 'حفظ البريد', [
      field('email', 'البريد الجديد', 'email', 'email'),
      field('emailPassword', 'كلمة المرور الحالية', 'password', 'current-password')])}
    <button class="btn wide" data-action="logout">خروج</button>`;
}

const MESSAGES = {
  profile: () => 'حُفظت بياناتك',
  password: () => 'تغيّرت كلمة مرورك، وخرج حسابك من الأجهزة الأخرى',
  email: () => (state.mail ? 'حُفظ بريدك الجديد. افتح رسالة التأكيد' : 'حُفظ بريدك الجديد'),
};

start({
  auth: 'user',
  parent: 'menu',
  load: async () => { await loadState().catch(() => {}); return state.user; },
  render: view,
  async submit(el) {
    const kind = el.dataset.form;
    await api(kind === 'profile' ? 'profile' : `${kind}/change`, Object.fromEntries(new FormData(el)));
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
