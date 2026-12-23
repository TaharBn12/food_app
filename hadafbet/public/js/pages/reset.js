import { api, visit } from '../util.js';
import { start } from '../shell.js';

start({
  async submit(form) {
    await api('password/reset', { token: location.hash.slice(1), password: form.password.value });
    visit('index.html', 'تغيّرت كلمة مرورك، وخرج حسابك من الأجهزة الأخرى');
  },
});
