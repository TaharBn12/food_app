import { $, DZD, api, html, money, mount, store, toast } from '../util.js';
import { state } from '../state.js';
import { setBalance, start } from '../shell.js';

const SYMBOL_EMOJI = {
  CHERRY: '🍒', LEMON: '🍋', ORANGE: '🍊', PLUM: '🍇', BELL: '🔔',
  BAR: 'BAR', SEVEN: '7', WILD: 'W', SCATTER: '⭐',
};

let spinning = false;
let freeSpins = 0;
let lastGrid = null;

const view = () => {
  if (state.site.disabledGames.includes('slots')) return html`<p class="empty box">هذه اللعبة متوقفة مؤقتًا.</p>`;
  return html`<div class="slots">
    <section class="panel game">
      <div class="slots-reels" id="reels"></div>
      <p id="result" role="status">اضغط دوّر لبدء اللعب</p>
      <div class="slots-controls">
        <label for="slot-stake">المبلغ (د.ج)</label>
        <input id="slot-stake" type="number" inputmode="decimal" min="10" step="any" value="${store.read('hb_slot_stake', 100)}">
        <button class="btn primary wide" id="spin-btn">دوّر</button>
        <button class="btn wide" id="free-btn" ${freeSpins <= 0 && html`disabled`}>دورة مجانية (${freeSpins})</button>
      </div>
      <p class="muted" id="win-line"></p>
      <p class="muted" id="free-info">دورات مجانية متبقية: ${freeSpins}</p>
    </section>
    <section class="panel">
      <h2>القواعد</h2>
      <ul>
        <li>5 بكرات × 3 صفوف، 20 خط فوز.</li>
        <li>WILD يعوّض أي رمز (ما عدا SCATTER).</li>
        <li>3+ SCATTER = دورات مجانية (×2 عائد) وإعادة تفعيل.</li>
        <li>الحد الأدنى 10 د.ج. كل دورة تخصم المبلغ بالكامل.</li>
      </ul>
    </section>
  </div>`;
};

function renderReels(grid) {
  const el = $('#reels');
  if (!el) return;
  const cols = grid.map((col) => html`<div class="slot-col">${col.map((s) => html`<div class="slot-cell ${s === 'WILD' ? 'wild' : ''} ${s === 'SCATTER' ? 'scatter' : ''}">${SYMBOL_EMOJI[s] || s}</div>`)}</div>`);
  mount(el, html`${cols}`);
}

async function spin(free = false) {
  if (spinning) return;
  spinning = true;
  const btn = $('#spin-btn');
  if (btn) btn.disabled = true;
  const stake = Number($('#slot-stake').value) || 0;
  store.write('hb_slot_stake', stake);
  try {
    const res = await api('slots/spin', { stake, free });
    lastGrid = res.grid;
    renderReels(res.grid);
    const payout = res.payout || 0;
    const result = $('#result');
    if (result) {
      result.className = payout > 0 ? 'won' : 'lost';
      result.textContent = payout > 0 ? `ربحت ${money(Math.round(payout * 100))} ${DZD}` : `خسرت ${money(Math.round(stake * 100))} ${DZD}`;
      if (res.scatterCount >= 3) result.textContent += ` · ${res.awarded} دورات مجانية!`;
    }
    setBalance(res.balance);
    freeSpins = res.freeSpins || 0;
    const fi = $('#free-info');
    if (fi) fi.textContent = `دورات مجانية متبقية: ${freeSpins}`;
    const fb = $('#free-btn');
    if (fb) { fb.disabled = freeSpins <= 0; fb.textContent = `دورة مجانية (${freeSpins})`; }
    if (freeSpins > 0 && free) {
      // auto continue not forced
    }
  } catch (e) {
    toast(e.message, 'bad');
  } finally {
    spinning = false;
    if (btn) btn.disabled = false;
  }
}

start({
  parent: 'games',
  render: view,
  after() {
    if (lastGrid) renderReels(lastGrid);
    const btn = $('#spin-btn');
    if (btn) btn.addEventListener('click', () => spin(false));
    const fb = $('#free-btn');
    if (fb) fb.addEventListener('click', () => spin(true));
    const stakeInput = $('#slot-stake');
    if (stakeInput) stakeInput.addEventListener('input', () => {
      const stake = Number(stakeInput.value) || 0;
      const wl = $('#win-line');
      if (wl) wl.textContent = `المبلغ: ${money(Math.round(stake * 100))} ${DZD}`;
    });
  },
});