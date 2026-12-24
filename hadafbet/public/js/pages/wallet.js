import { DZD, api, html, money, shortDate, toast } from '../util.js';
import { WITHDRAW_METHODS } from '../shared/deposits.js';
import { state } from '../state.js';
import { reload, setBalance, start } from '../shell.js';

const TX = {
  welcome: 'رصيد الترحيب', invitee_bonus: 'مكافأة رمز الدعوة', refill: 'تعبئة', bet: 'توقع', bet_win: 'ربح توقع', bet_void: 'إرجاع توقع',
  bet_bonus: 'توقع من رصيد المكافأة', game: 'لعبة', game_win: 'ربح لعبة', game_void: 'إرجاع لعبة', referral_claim: 'تحويل أرباح الإحالة', promo: 'هدية برمز',
  deposit: 'إيداع', deposit_bonus: 'مكافأة أول إيداع', withdrawal: 'سحب', withdrawal_refund: 'إرجاع سحب',
};
const WSTATUS = { pending: 'قيد المراجعة', approved: 'مقبول', paid: 'مدفوع', rejected: 'مرفوض' };
const WBADGE = { pending: 'pending', approved: 'won', rejected: 'lost' };

const view = ({ transactions, withdrawals }, user) => html`<section class="panel wallet-top">
    <div><span class="muted">الرصيد الرئيسي</span><strong class="big">${money(user.balance)} <small>${DZD}</small></strong><span class="muted">قابل للسحب</span></div>
    <div class="bonus-box"><span class="muted">رصيد المكافأة</span><strong>${money(user.bonusBalance ?? 0)} <small>${DZD}</small></strong>
      <span class="muted">يُستعمل في قسيمة من ${state.rules.bonus?.legs ?? 3} مباريات، كل سعر ${state.rules.bonus?.minOdds ?? 1.4} أو أكثر، وعلى نتيجة المباراة أو الفرصة المزدوجة فقط. الأرباح تُضاف إلى الرصيد الرئيسي.</span></div>
  </section>
  <section class="panel"><h2>سحب الرصيد</h2>
    <p class="lead">الحد الأدنى ${money(state.rules.withdrawal?.min ?? 50000)} ${DZD}، والحد الأقصى ${money(state.rules.withdrawal?.max ?? 10000000)} ${DZD}. تُخصم المبالغ من الرصيد الرئيسي فور إرسال الطلب، وتُراجع من الإدارة.</p>
    <form novalidate><div class="auth-grid">
      <div class="field"><label for="w-amount">المبلغ (${DZD})</label><input id="w-amount" name="amount" type="number" min="${(state.rules.withdrawal?.min ?? 50000) / 100}" max="${(state.rules.withdrawal?.max ?? 10000000) / 100}" step="1" required inputmode="numeric"></div>
      <div class="field"><label for="w-method">طريقة السحب</label><select id="w-method" name="method" required>${WITHDRAW_METHODS.map((m) => html`<option value="${m}">${m}</option>`)}</select></div>
      <div class="field"><label for="w-account">رقم الحساب / RIP / المحفظة</label><input id="w-account" name="account" type="text" required minlength="6" maxlength="80" dir="ltr"></div>
    </div>
    <div class="form-error" role="alert" hidden></div>
    <button class="btn primary" type="submit">إرسال طلب السحب</button></form>
    ${withdrawals.length ? html`<div class="table-wrap" style="margin-top:12px"><table><thead><tr><th>المعرّف</th><th>المبلغ</th><th>الطريقة</th><th>الحساب</th><th>الحالة</th><th>التاريخ</th><th>المراجعة</th></tr></thead>
      <tbody>${withdrawals.map((w) => html`<tr><td>#${w.id}</td><td>${money(w.amount)} ${DZD}</td><td><bdi>${w.method}</bdi></td><td><bdi dir="ltr">${w.account}</bdi></td><td><span class="badge ${WBADGE[w.status]}">${WSTATUS[w.status]}</span></td><td><bdi dir="ltr">${shortDate(w.created_at)}</bdi></td><td>${w.reviewed_at ? html`${shortDate(w.reviewed_at)}${w.review_note ? html`<br><small class="muted">${w.review_note}</small>` : ''}` : '–'}</td></tr>`)}</tbody></table></div>` : html`<p class="empty" style="margin-top:12px">لا توجد طلبات سحب بعد.</p>`}
  </section>
  <section class="panel"><h2>آخر العمليات</h2><div class="table-wrap"><table><thead><tr><th>العملية</th><th>المبلغ</th><th>الرصيد بعدها</th><th>الوقت</th></tr></thead>
    <tbody>${transactions.map((t) => html`<tr><td>${TX[t.type] ?? t.type}${t.bucket === 'bonus' ? html` <small class="muted">· حساب المكافأة</small>` : ''}</td><td class="${t.amount > 0 ? 'plus' : ''}"><bdi dir="ltr">${t.amount > 0 && '+'}${money(t.amount)} ${DZD}</bdi></td><td>${money(t.balance_after)} ${DZD}</td><td><bdi dir="ltr">${shortDate(t.created_at)}</bdi></td></tr>`)}</tbody></table></div></section>`;

start({
  auth: 'user',
  parent: 'menu',
  settles: true,
  load: () => api('wallet'),
  render: (data) => view(data, state.user),
  async submit(form) {
    const { balance } = await api('withdrawals', Object.fromEntries(new FormData(form)));
    setBalance(balance);
    toast('أُرسل طلب السحب إلى الإدارة', 'good');
    await reload();
  },
});
