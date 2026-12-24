import { DZD, api, html, money } from '../util.js';
import { state } from '../state.js';
import { icon } from '../icons.js';
import { figures, head } from '../bet-view.js';
import { draw, start } from '../shell.js';

const DAY = 86_400_000;
const PERIODS = [['7', 'أسبوع'], ['30', 'شهر'], ['', 'الكل']];
const FILTERS = [['', 'كلها'], ['open', 'قيد الانتظار'], ['won', 'رابحة'], ['lost', 'خاسرة'], ['void', 'ملغاة']];
let period = '30';
let status = '';

const chips = (action, list, value) => html`<div class="filters swipe" role="group">${list.map(([id, name]) => html`<button data-action="${action}" data-value="${id}" aria-pressed="${id === value}">${name}</button>`)}</div>`;

function view({ bets }) {
  const inPeriod = bets.filter((b) => !period || b.created_at > Date.now() - period * DAY);
  const shown = inPeriod.filter((b) => !status || b.status === status);
  const sum = (list, key) => list.reduce((t, b) => t + b[key], 0);
  const settled = shown.filter((b) => b.status !== 'open');
  const net = sum(settled, 'payout') - sum(settled, 'stake');
  return html`<div class="balance-head"><span class="muted">الرصيد</span><strong>${money(state.user.balance)} <small>${DZD}</small></strong></div>
    ${chips('period', PERIODS, period)}${chips('status', FILTERS, status)}
    <section class="panel"><h2>إحصاءات الفترة</h2><p>التوقعات: <b>${shown.length}</b> · المبلغ: <b>${money(sum(shown, 'stake'))} ${DZD}</b> · صافي المحسومة: <b class="${net > 0 ? 'plus' : ''}" dir="ltr">${net > 0 && '+'}${money(net)} ${DZD}</b></p></section>
    ${shown.length ? shown.map((b) => html`<a class="bet-card" href="bet.html?id=${b.id}"><header>${head(b)}${icon('next')}</header>${figures(b)}</a>`)
      : html`<p class="empty box">لا توجد توقعات هنا. <a href="upcoming.html">تصفح المباريات القادمة</a></p>`}`;
}

start({
  auth: 'user',
  settles: true,
  load: () => api('bets'),
  render: view,
  actions: {
    period: (el) => { period = el.dataset.value; draw(); },
    status: (el) => { status = el.dataset.value; draw(); },
  },
});
