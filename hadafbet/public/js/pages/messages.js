import { api, html, shortDate } from '../util.js';
import { state } from '../state.js';
import { renderChrome, start } from '../shell.js';

const item = (m, extra = '') => html`<article class="panel message ${extra}"><time class="muted"><bdi dir="ltr">${shortDate(m.created_at)}</bdi></time>
  <h2><bdi>${m.title}</bdi></h2><p dir="auto">${m.body}</p>${m.link && html`<a class="btn primary wide" href="${m.link}">افتح</a>`}</article>`;

start({
  parent: 'menu',
  async load() {
    const data = await api('messages');
    if (state.user?.unread) {
      await api('messages/read', {});
      state.user.unread = 0;
      renderChrome();
    }
    return data;
  },
  render: ({ messages, notices = [] }) => (messages.length || notices.length
    ? html`${notices.map((n) => item(n, 'notice'))}${messages.map((m) => item(m))}`
    : html`<p class="empty box">لا توجد رسائل بعد.</p>`),
});
