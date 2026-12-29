import { html, api } from '../util.js';
import { start } from '../shell.js';
import { state as appState } from '../state.js';

const BUILTIN = [
  {
    id: 'phaser-slots',
    name: 'سلوتس الفيديو',
    text: '5 بكرات و20 خط ربح',
    emoji: '🎰',
    href: `play.html?game=phaser-slots&name=${encodeURIComponent('سلوتس الفيديو')}`,
  },
  { id: 'blackjack', name: 'بلاك جاك', text: 'اقترب من 21 دون تجاوزها', emoji: '🃏', href: 'blackjack.html' },
  { id: 'chicken-road', name: 'تشيكن رود', text: 'اعبر الطريق واجمع الأرباح', emoji: '🐔', href: 'chicken-road.html' },
];

start({
  parent: 'games',
  load: async () => {
    let external = { configured: false, games: [] };
    try { external = await api('casino/games'); } catch { /* keep empty */ }
    return external;
  },
  render: (data) => {
    const builtin = BUILTIN.filter((g) => !appState.site.disabledGames.includes(g.id));
    const external = (data?.games || []).slice(0, 60);
    return html`${builtin.length ? html`<section class="panel"><h2>ألعاب الكازينو</h2>
        <div class="games">${builtin.map((g) => html`<a class="game-card bj-card-tile" href="${g.href}">
          <span class="bj-emoji" aria-hidden="true">${g.emoji}</span><strong>${g.name}</strong><span>${g.text}</span></a>`)}</div>
      </section>` : ''}
      <section class="panel"><h2>ألعاب المزوّد</h2>${data?.configured
        ? (external.length
          ? html`<div class="games">${external.map((g) => html`<button class="btn" data-action="launch" data-code="${g.game_code}" data-name="${g.name || ''}">${g.name || g.game_code}</button>`)}</div>`
          : html`<p class="empty">لا توجد ألعاب.</p>`)
        : html`<p class="empty">ألعاب المزوّد غير مُعدة بعد. عيّن HUB88_* في البيئة.</p>`}
      </section>`;
  },
  actions: {
    async launch(el) {
      const name = el.dataset.name ? `&name=${encodeURIComponent(el.dataset.name)}` : '';
      location.href = `play.html?game=${encodeURIComponent(el.dataset.code)}${name}`;
    },
  },
});
