import { api, visit } from '../util.js';
import { params, start } from '../shell.js';

// Only pages of this site, so a crafted link cannot send people elsewhere.
const next = /^[a-z]+\.html(\?|$)/.test(params.get('next') ?? '') ? params.get('next') : 'index.html';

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
    await api('login', Object.fromEntries(new FormData(form)));
    visit(next);
  },
});
