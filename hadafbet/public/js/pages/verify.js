import { api, html } from '../util.js';
import { state } from '../state.js';
import { loadState, renderChrome, start } from '../shell.js';

start({
  async load() {
    try {
      await api('email/confirm', { token: location.hash.slice(1) });
    } catch (error) {
      return error;
    }
    if (state.user) state.user.verified = true;
    await loadState().catch(() => {});
    if (state.user) state.user.verified = true;
    renderChrome();
    return null;
  },
  render: (error) => error
    ? html`<p>${error.message}</p><a class="btn primary wide" href="account.html">حسابي</a>`
    : html`<p>تم تأكيد بريدك.</p><a class="btn primary wide" href="${state.user ? 'index.html' : 'login.html'}">${state.user ? 'إلى الرئيسية' : 'تسجيل الدخول'}</a>`,
});
