import { $, api, html, mount } from '../util.js';
import { start } from '../shell.js';

start({
  auth: 'guest',
  async submit(form) {
    const email = form.email.value.trim();
    await api('password/forgot', { email });
    form.hidden = true;
    mount($('#sent'), html`<p class="lead">إن كان <bdi>${email}</bdi> مسجلًا عندنا فستصلك رسالة خلال دقائق. الرابط صالح ساعة واحدة.</p>
      <p class="lead">لم تصل؟ ابحث في الرسائل غير المرغوبة (Spam).</p>`);
  },
});
