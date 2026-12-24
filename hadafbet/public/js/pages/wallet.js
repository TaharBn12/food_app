import { api, html, points, shortDate } from '../util.js';
import { state } from '../state.js';
import { reload, setBalance, start } from '../shell.js';

const TX = {
  welcome: 'رصيد الترحيب', invitee_bonus: 'مكافأة رمز الدعوة', refill: 'تعبئة مجانية', bet: 'توقع', bet_win: 'ربح توقع', bet_void: 'إرجاع توقع',
  game: 'لعبة', game_win: 'ربح لعبة', game_void: 'إرجاع لعبة', referral_claim: 'تحويل أرباح الإحالة', promo: 'هدية برمز', deposit: 'إيداع',
};

const view = ({ transactions }, user) => html`<section class="panel wallet-top"><div><span class="muted">الرصيد</span><strong class="big">${points(user.balance)}</strong><span class="muted">نقطة افتراضية بلا قيمة مالية</span></div>
    ${user.balance < 10_000 && html`<button class="btn primary" data-action="refill">تعبئة مجانية حتى 1,000</button>`}</section>
  <section class="panel"><h2>آخر العمليات</h2><div class="table-wrap"><table><thead><tr><th>العملية</th><th>المبلغ</th><th>الرصيد بعدها</th><th>الوقت</th></tr></thead>
    <tbody>${transactions.map((t) => html`<tr><td>${TX[t.type] ?? t.type}</td><td class="${t.amount > 0 ? 'plus' : ''}"><bdi dir="ltr">${t.amount > 0 && '+'}${points(t.amount)}</bdi></td><td>${points(t.balance_after)}</td><td><bdi dir="ltr">${shortDate(t.created_at)}</bdi></td></tr>`)}</tbody></table></div></section>`;

start({
  auth: 'user',
  parent: 'menu',
  settles: true,
  load: () => api('wallet'),
  render: (data) => view(data, state.user),
  actions: {
    async refill() {
      setBalance((await api('wallet/refill', {})).balance);
      await reload();
    },
  },
});
