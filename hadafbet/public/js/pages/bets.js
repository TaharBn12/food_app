import { api, html, points, shortDate } from '../util.js';
import { marketName, selectionName } from '../state.js';
import { badge } from '../matches.js';
import { start } from '../shell.js';

const STATUS = { open: 'قيد الانتظار', won: 'رابح', lost: 'خاسر', void: 'مُلغى' };

function betCard(b) {
  const open = b.status === 'open';
  return html`<article class="panel bet">
    <header><strong>${b.selections.length > 1 ? `قسيمة مجمعة (${b.selections.length})` : 'توقع فردي'}</strong>
      <span class="muted">رقم ${b.id} · <bdi>${shortDate(b.created_at)}</bdi></span><span class="badge ${b.status}">${STATUS[b.status]}</span></header>
    <ul>${b.selections.map((s) => html`<li><a href="match.html?id=${s.match_id}">${badge(s.home, s.home_logo)}${badge(s.away, s.away_logo)} <bdi>${s.home} - ${s.away}</bdi></a>
      <span class="muted">${marketName(s.market, s.sport)}: ${selectionName(s.market, s.selection, s.line, s)}</span>
      <span class="mini-score">${s.home_score !== null && `${s.home_score} - ${s.away_score}`}</span>
      <b>${s.odds.toFixed(2)}</b>${b.selections.length > 1 && html`<span class="badge ${s.result}">${STATUS[s.result]}</span>`}</li>`)}</ul>
    <footer><span>المبلغ <b>${points(b.stake)}</b></span><span>السعر <b>${b.odds.toFixed(2)}</b></span>
      <span>${open ? 'العائد المحتمل' : 'العائد'} <b>${points(open ? Math.floor(b.stake * b.odds + 1e-6) : b.payout)}</b></span></footer></article>`;
}

start({
  auth: 'user',
  settles: true,
  load: () => api('bets'),
  render: ({ bets }) => (bets.length ? html`${bets.map(betCard)}` : html`<p class="empty box">لم تسجّل أي توقع بعد. <a href="upcoming.html">تصفح المباريات القادمة</a></p>`),
});
