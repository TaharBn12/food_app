import { $, REMOTE, api, store, visit } from '../util.js';
import { state } from '../state.js';
import { params, start } from '../shell.js';

const INVITE_DAYS = 30;
const code = params.get('ref');
if (/^[A-Za-z0-9]{4,12}$/.test(code ?? '')) {
  store.write('hb_ref', { code: code.toUpperCase(), at: Date.now() });
  if (REMOTE) api('invite', { code }).catch(() => {}); // the server counts its own /r/CODE links itself
}
const saved = store.read('hb_ref', null);
if (saved && Date.now() - saved.at < INVITE_DAYS * 86_400_000) $('#f-referralCode').value = saved.code;

for (const button of document.querySelectorAll('[data-toggle-password]')) {
  button.addEventListener('click', () => {
    const input = document.getElementById(button.dataset.togglePassword);
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    button.textContent = show ? 'إخفاء' : 'إظهار';
    button.setAttribute('aria-label', show ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور');
  });
}

start({
  auth: 'guest',
  async submit(form) {
    const values = Object.fromEntries(new FormData(form));
    await api('register', { ...values, adult: form.adult.checked });
    visit('index.html', state.mail ? 'أُنشئ حسابك. أرسلنا رابط تأكيد إلى بريدك' : 'أُنشئ حسابك. أضف رصيدك عبر الإيداع');
  },
});
