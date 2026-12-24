import { html } from '../util.js';
import { api, toast } from '../util.js';
import { start } from '../shell.js';

start({
  render: (data) => {
    if (!data?.configured) {
      return html`<p class="empty">كازينو غير مُعد. عيّن HUB88_* في البيئة.</p>`;
    }
    const games = data.games || [];
    if (!games.length) return html`<p class="empty">لا توجد ألعاب.</p>`;
    return html`${games.slice(0, 60).map((g) => html`
      <button class="btn" data-action="launch" data-code="${g.game_code}">${g.name || g.game_code}</button>
    `)}`;
  },
  load: async () => api('casino/games'),
  actions: {
    async launch(el) {
      const result = await api('casino/launch', { gameCode: el.dataset.code });
      const frame = document.getElementById('gameFrame');
      frame.src = result.url;
      frame.style.display = 'block';
      frame.scrollIntoView();
    },
  },
});