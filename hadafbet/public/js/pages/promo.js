import { DZD, api, html, money, toast } from '../util.js';
import { icon } from '../icons.js';
import { setBalance, start } from '../shell.js';

start({
  auth: 'user',
  parent: 'menu',
  render: () => html`<div class="strip">${icon('gift')}<span><strong>أكواد الهدايا</strong><small>تنشرها الإدارة، ولكل حساب استعمال واحد لكل رمز</small></span></div>
    <form class="panel" novalidate><div class="field"><label for="f-code">الرمز</label><input id="f-code" name="code" dir="ltr" maxlength="16" autocomplete="off" required aria-describedby="e-code"><small id="e-code"></small></div>
      <p class="form-error" role="alert"></p><button class="btn primary wide">استعمال الرمز</button></form>`,
  async submit(form) {
    const { amount, balance } = await api('promo', { code: form.code.value });
    setBalance(balance);
    form.reset();
    toast(`أُضيف ${money(amount)} ${DZD} إلى رصيدك`, 'good');
  },
});
