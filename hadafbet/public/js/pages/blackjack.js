import { $, DZD, api, html, money, mount, store, toast } from '../util.js';
import { state } from '../state.js';
import { setBalance, start } from '../shell.js';

let hand = null;
let busy = false;

const card = (c, hidden = false) => html`<span class="bj-card ${hidden ? 'back' : ''} ${!hidden && (c.s === '♥' || c.s === '♦') ? 'red' : ''}">
  ${hidden ? '' : html`<b>${c.r}</b><i>${c.s}</i>`}</span>`;

const view = () => {
  if (state.site.disabledGames.includes('blackjack')) return html`<p class="empty box">هذه اللعبة متوقفة مؤقتًا.</p>`;
  return html`<div class="blackjack">
    <div class="slots-bg" aria-hidden="true"></div>
    <section class="panel game bj-table">
      <div class="bj-head"><h2>بلاك جاك</h2><span class="bj-badge">6 مجموعات</span></div>
      <div class="bj-row"><span class="bj-label">الموزّع <b id="dealer-total">–</b></span><div id="dealer-cards"></div></div>
      <div class="bj-row"><span class="bj-label">أنت <b id="player-total">–</b></span><div id="player-cards"></div></div>
      <p id="bj-result" role="status">${state.user ? 'اضغط وزّع لبدء الجولة' : 'سجّل الدخول للعب'}</p>
      <div class="slots-controls">
        <label for="bj-stake">المبلغ (د.ج)</label>
        <input id="bj-stake" type="number" inputmode="decimal" min="10" step="any" value="${store.read('hb_bj_stake', 100)}">
        <div class="slots-btns">
          <button class="btn primary wide" id="bj-deal" type="button">${state.user ? 'وزّع' : 'دخول'}</button>
          <button class="btn wide" id="bj-hit" type="button" disabled>بطاقة</button>
          <button class="btn wide" id="bj-stand" type="button" disabled>توقّف</button>
          <button class="btn wide" id="bj-double" type="button" disabled>مضاعفة</button>
        </div>
      </div>
    </section>
    <section class="panel">
      <h2>القواعد</h2>
      <ul>
        <li>الهدف الاقتراب من 21 دون تجاوزها.</li>
        <li>الآس = 1 أو 11، والصور = 10.</li>
        <li>بلاك جاك طبيعي (آس + 10) يدفع 3 إلى 2.</li>
        <li>المضاعفة متاحة في أول بطاقتين وتضاعف المبلغ.</li>
        <li>الموزّع يقف عند 17 أو أكثر.</li>
        <li>الحد الأدنى 10 د.ج.</li>
      </ul>
      <p class="muted">اللعب للترفيه. ضع حدودًا لنفسك.</p>
    </section>
  </div>`;
};

function renderHand() {
  const dealerEl = $('#dealer-cards');
  const playerEl = $('#player-cards');
  if (!dealerEl || !playerEl) return;
  const h = hand;
  if (!h) {
    mount(dealerEl, html`<span class="bj-empty">—</span>`);
    mount(playerEl, html`<span class="bj-empty">—</span>`);
    $('#dealer-total').textContent = '–';
    $('#player-total').textContent = '–';
    setButtons(!busy, false, false, false);
    return;
  }
  const hidden = h.dealerHidden ? 1 : -1;
  mount(dealerEl, html`${h.dealer.map((c, i) => card(c, i === hidden))}`);
  mount(playerEl, html`${h.player.map((c) => card(c, false))}`);
  $('#dealer-total').textContent = h.dealerHidden ? '?' : h.dealerTotal;
  $('#player-total').textContent = h.playerTotal;
  const active = h.status === 'player';
  setButtons(!active, active, active, active && h.player.length === 2 && !h.doubled);
  const el = $('#bj-result');
  if (active) {
    el.className = '';
    el.textContent = h.playerTotal === 21 ? '21! اضغط توقّف' : 'اختر بطاقة أو توقّف';
  } else {
    const text = {
      blackjack: `بلاك جاك! ربحت ${money(h.payout)} ${DZD}`,
      win: `فزت! العائد ${money(h.payout)} ${DZD}`,
      push: `تعادل. عاد مبلغك ${money(h.payout)} ${DZD}`,
      lose: `خسرت ${money(h.totalBet)} ${DZD}`,
    }[h.result] || 'انتهت الجولة';
    el.className = h.result === 'lose' ? 'lost' : 'won';
    el.textContent = text;
  }
}

function setButtons(deal, hit, stand, double) {
  const set = (id, on) => { const b = $(id); if (b) b.disabled = !on; };
  set('#bj-deal', deal && !busy);
  set('#bj-hit', hit && !busy);
  set('#bj-stand', stand && !busy);
  set('#bj-double', double && !busy);
}

async function call(action) {
  if (busy) return;
  if (state.site.disabledGames.includes('blackjack')) return;
  busy = true;
  setButtons(false, false, false, false);
  const body = action === 'deal' ? { stake: Number($('#bj-stake')?.value) || 0 } : {};
  if (action === 'deal') store.write('hb_bj_stake', body.stake);
  try {
    const res = await api(`blackjack/${action}`, body);
    hand = res.hand;
    setBalance(res.balance);
    renderHand();
    if (hand?.status === 'done') toast(
      hand.result === 'lose' ? `خسرت ${money(hand.totalBet)} ${DZD}` : `ربحت ${money(hand.payout)} ${DZD}`,
      hand.result === 'lose' ? 'bad' : 'good',
    );
  } catch (error) {
    toast(error.message, 'bad');
    renderHand();
  } finally {
    busy = false;
    if (hand) renderHand(); else setButtons(true, false, false, false);
  }
}

start({
  parent: 'games',
  load: async () => {
    if (!state.user) return { hand: null };
    try {
      const res = await api('blackjack/state');
      hand = res.hand;
      if (res.balance != null) setBalance(res.balance);
    } catch { /* keep defaults */ }
    return { hand };
  },
  render: view,
  after() {
    renderHand();
    $('#bj-deal')?.addEventListener('click', () => {
      if (!state.user) { location.href = 'login.html?next=blackjack.html'; return; }
      call('deal');
    });
    $('#bj-hit')?.addEventListener('click', () => call('hit'));
    $('#bj-stand')?.addEventListener('click', () => call('stand'));
    $('#bj-double')?.addEventListener('click', () => call('double'));
  },
});
