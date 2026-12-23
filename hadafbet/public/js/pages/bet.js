import { api, html, shortDate, toast } from '../util.js';
import { leagueName, marketName, selectionName } from '../state.js';
import { badge } from '../matches.js';
import { STATUS, figures, head } from '../bet-view.js';
import { loadCode, slipCode } from '../slip.js';
import { params, start } from '../shell.js';

let bet;

function view({ bets }) {
  bet = bets.find((b) => b.id === Number(params.get('id')));
  if (!bet) return html`<p class="empty box">لم نجد هذا التوقع. <a href="bets.html">كل توقعاتي</a></p>`;
  const done = bet.selections.filter((s) => s.result !== 'open').length;
  return html`<section class="bet-card"><header>${head(bet)}</header><p class="done">المباريات: ${bet.selections.length} · حُسمت ${done}</p>${figures(bet)}</section>
    ${bet.selections.map((s) => html`<article class="bet-card leg">
      <small class="muted"><bdi>${leagueName(s.league ?? '')}</bdi></small>
      <a class="versus-line" href="match.html?id=${s.match_id}"><span><bdi>${s.home}</bdi>${badge(s.home, s.home_logo)}</span><b>${s.home_score === null ? 'VS' : `${s.home_score} : ${s.away_score}`}</b><span>${badge(s.away, s.away_logo)}<bdi>${s.away}</bdi></span></a>
      <dl><dt>${marketName(s.market, s.sport)}: ${selectionName(s.market, s.selection, s.line, s)}</dt><dd>${s.odds.toFixed(2)}</dd><dt>الحالة</dt><dd class="st-${s.result}">${STATUS[s.result]}</dd></dl></article>`)}
    <button class="btn wide" data-action="again">أعد إضافة المفتوح منها إلى القسيمة</button>
    <button class="btn wide" data-action="copy">نسخ رمز القسيمة</button>`;
}

start({
  auth: 'user',
  parent: 'bets',
  settles: true,
  load: () => api('bets'),
  render: view,
  actions: {
    again: () => {
      const added = loadCode(slipCode(bet.selections));
      toast(added ? `أُضيف ${added} إلى القسيمة` : 'لم يبقَ منها توقع مفتوح', added ? 'good' : 'bad');
    },
    copy: async () => {
      const code = slipCode(bet.selections);
      try { await navigator.clipboard.writeText(code); toast('تم النسخ', 'good'); } catch { toast(code); }
    },
  },
});
