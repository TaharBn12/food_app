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
let session = { spins: 0, wagered: 0, won: 0, net: 0 };
let stats = { totalSpins: 0, totalWagered: 0, totalWon: 0, maxWin: 0 };
let streak = 0;
let autoSpin = false;
let autoTimer = null;

const view = () => {
  if (state.site.disabledGames.includes('slots')) return html`<p class="empty box">هذه اللعبة متوقفة مؤقتًا.</p>`;
  return html`<div class="slots">
    <div class="slots-bg" aria-hidden="true"></div>
    <section class="panel game slots-machine">
      <div class="slots-header">
        <h2>سلوتس كلاسيك</h2>
        <span class="slots-badge" id="hot-badge">🔥 ساخن</span>
      </div>
      <div class="slots-reels" id="reels"></div>
      <div class="slots-winline" id="win-line"></div>
      <p id="result" role="status">اضغط دوّر لبدء اللعب</p>
      <div class="slots-controls">
        <label for="slot-stake">المبلغ (د.ج)</label>
        <div class="slots-stake-row">
          <input id="slot-stake" type="number" inputmode="decimal" min="10" step="any" value="${store.read('hb_slot_stake', 100)}">
          <button class="btn ghost" id="suggest-btn" type="button" title="اقتراح">اقتراح</button>
        </div>
        <div class="slots-btns">
          <button class="btn primary wide" id="spin-btn">دوّر</button>
          <button class="btn wide" id="free-btn" ${freeSpins <= 0 && html`disabled`}>مجاني (${freeSpins})</button>
          <button class="btn wide" id="auto-btn" type="button">${autoSpin ? 'إيقاف تلقائي' : 'تلقائي'}</button>
        </div>
      </div>
      <div class="slots-meta">
        <span>دورات مجانية: <b id="free-info">${freeSpins}</b></span>
        <span>تتابع: <b id="streak-info">${streak}</b></span>
      </div>
    </section>
    <section class="panel">
      <h2>إحصاءات الجلسة</h2>
      <div class="slots-stats">
        <div><span>دورات</span><b id="s-spins">${session.spins}</b></div>
        <div><span>مصروف</span><b id="s-wagered">${money(session.wagered)}</b></div>
        <div><span>ربح</span><b id="s-won">${money(session.won)}</b></div>
        <div><span>صافي</span><b id="s-net" class="${session.net >= 0 ? 'pos' : 'neg'}">${money(session.net)}</b></div>
      </div>
      <h3>إجمالي</h3>
      <div class="slots-stats">
        <div><span>دورات</span><b id="t-spins">${stats.totalSpins}</b></div>
        <div><span>أكبر ربح</span><b id="t-max">${money(stats.maxWin)}</b></div>
        <div><span>إجمالي ربح</span><b id="t-won">${money(stats.totalWon)}</b></div>
      </div>
    </section>
    <section class="panel">
      <h2>جدول الأرباح (× المبلغ لكل خط)</h2>
      <div class="slots-paytable">
        <span>🍒 5/15/40/100</span><span>🍋 4/12/30/80</span><span>🍊 6/18/45/120</span>
        <span>🍇 8/25/60/160</span><span>🔔 12/40/100/260</span><span>BAR 20/80/250/700</span>
        <span>7 50/200/1000/3000</span><span>W 50/250/800</span><span>⭐ 2/10/50/150</span>
      </div>
    </section>
    <section class="panel">
      <h2>القواعد</h2>
      <ul>
        <li>5 بكرات × 3 صفوف، 20 خط فوز.</li>
        <li>WILD يعوّض أي رمز (ما عدا SCATTER).</li>
        <li>3+ SCATTER = دورات مجانية (×2 عائد) وإعادة تفعيل.</li>
        <li>الحد الأدنى 10 د.ج.</li>
        <li>حد أقصى ربح 25× المبلغ.</li>
      </ul>
      <p class="muted">اللعب للترفيه. ضع حدودًا لنفسك.</p>
    </section>
  </div>`;
};

let winPositions = new Set();
function renderReels(grid, blur = false) {
  const el = $('#reels');
  if (!el) return;
  const cols = grid.map((col, ci) => html`<div class="slot-col ${blur ? 'spinning' : ''}" style="--delay:${ci * 0.12}s">
    ${col.map((s, ri) => html`<div class="slot-cell ${s === 'WILD' ? 'wild' : ''} ${s === 'SCATTER' ? 'scatter' : ''} ${blur ? 'blur' : ''} ${winPositions.has(ci + ',' + ri) ? 'win' : ''}">${SYMBOL_EMOJI[s] || s}</div>`)}
  </div>`);
  mount(el, html`${cols}`);
}

function spinSymbols() {
  // random placeholder grid for spin animation
  const syms = Object.keys(SYMBOL_EMOJI);
  const grid = [];
  for (let r = 0; r < 5; r++) {
    const col = [];
    for (let i = 0; i < 3; i++) col.push(syms[Math.floor(Math.random() * syms.length)]);
    grid.push(col);
  }
  return grid;
}

function updateMeta() {
  const fi = $('#free-info'); if (fi) fi.textContent = freeSpins;
  const si = $('#streak-info'); if (si) si.textContent = streak;
  const fb = $('#free-btn');
  if (fb) { fb.disabled = freeSpins <= 0; fb.textContent = `مجاني (${freeSpins})`; }
  const hi = $('#hot-badge');
  if (hi) hi.style.display = (streak <= -3) ? 'none' : '';
}

function updateSession() {
  const set = (id, v) => { const e = $(id); if (e) e.textContent = v; };
  set('#s-spins', session.spins);
  set('#s-wagered', money(session.wagered));
  set('#s-won', money(session.won));
  const netEl = $('#s-net');
  if (netEl) { netEl.textContent = money(session.net); netEl.className = session.net >= 0 ? 'pos' : 'neg'; }
  set('#t-spins', stats.totalSpins);
  set('#t-max', money(stats.maxWin));
  set('#t-won', money(stats.totalWon));
}

async function spin(free = false) {
  if (spinning) return;
  spinning = true;
  const btn = $('#spin-btn');
  if (btn) btn.disabled = true;
  const stakeInput = $('#slot-stake');
  const stake = Number(stakeInput?.value) || 0;
  if (stakeInput) store.write('hb_slot_stake', stake);

  const resultEl = $('#result');
  if (resultEl) { resultEl.className = ''; resultEl.textContent = 'جارٍ الدوران…'; }

  winPositions = new Set();
  // start spin animation
  let animTimer = setInterval(() => renderReels(spinSymbols(), true), 80);

  const apiPromise = api('slots/spin', { stake, free }).catch((e) => ({ __err: e }));
  const delayPromise = new Promise((res) => setTimeout(res, 1800));
  const [res] = await Promise.all([apiPromise, delayPromise]);
  clearInterval(animTimer);

  if (res && res.__err) {
    toast(res.__err.message, 'bad');
    spinning = false;
    if (btn) btn.disabled = false;
    if (resultEl) resultEl.textContent = 'اضغط دوّر لبدء اللعب';
    return;
  }

  lastGrid = res.grid;
  winPositions = new Set();
  for (const w of (res.wins || [])) {
    const line = w.line || [];
    for (let ci = 0; ci < line.length; ci++) winPositions.add(ci + ',' + line[ci]);
  }
  // staggered stop
  const cols = res.grid.length;
  for (let i = 0; i < cols; i++) {
    await new Promise((r) => setTimeout(r, 180));
    // render partial: final columns up to i, spinning rest
    const partial = res.grid.map((col, ci) => (ci <= i ? col : spinSymbols()[ci]));
    renderReels(partial, ci < cols - 1);
  }
  renderReels(res.grid, false);

  const payout = res.payout || 0;
  if (resultEl) {
    resultEl.className = payout > 0 ? 'won' : 'lost';
    let text = payout > 0 ? `ربحت ${money(payout)} ${DZD}` : `خسرت ${money(Math.round((free ? 0 : stake) * 100))} ${DZD}`;
    if (res.scatterCount >= 3) text += ` · ${res.awarded} دورات مجانية!`;
    if (res.bigWin) text = `🎉 فوز كبير! ${text}`;
    if (res.nearMiss && payout === 0) text += ' (قريب!)';
    if (res.rescue) text += ' · دورة rescue مجانية!';
    resultEl.textContent = text;
  }

  if (payout > 0) {
    const wl = $('#win-line');
    if (wl) wl.textContent = `✨ ${res.wins?.length || 0} خط فوز`;
    flashWin();
  } else {
    const wl = $('#win-line'); if (wl) wl.textContent = '';
  }

  setBalance(res.balance);
  freeSpins = res.freeSpins || 0;
  streak = res.streak || 0;
  session = res.session || session;
  stats = res.stats || stats;
  updateMeta();
  updateSession();

  if (res.suggestion) {
    const sug = $('#suggest-btn');
    if (sug) sug.dataset.value = res.suggestion / 100;
  }

  // auto spin
  if (autoSpin && !free) {
    autoTimer = setTimeout(() => spin(false), 2200);
  } else if (free && freeSpins > 0 && autoSpin) {
    autoTimer = setTimeout(() => spin(true), 2200);
  }

  spinning = false;
  if (btn) btn.disabled = false;
}

function flashWin() {
  const el = $('#reels');
  if (!el) return;
  el.classList.remove('flash');
  void el.offsetWidth;
  el.classList.add('flash');
  setTimeout(() => el.classList.remove('flash'), 1200);
}

function toggleAuto() {
  autoSpin = !autoSpin;
  const b = $('#auto-btn');
  if (b) b.textContent = autoSpin ? 'إيقاف تلقائي' : 'تلقائي';
  if (!autoSpin && autoTimer) { clearTimeout(autoTimer); autoTimer = null; }
}

start({
  parent: 'games',
  load: async () => {
    if (state.user?.slotFreeSpins != null) freeSpins = state.user.slotFreeSpins || 0;
    try {
      const d = await api('slots/stats');
      freeSpins = d.freeSpins ?? freeSpins;
      streak = d.streak ?? streak;
      stats = d.stats || stats;
      session = d.session || session;
    } catch { /* keep defaults */ }
    return null;
  },
  render: view,
  after() {
    if (lastGrid) renderReels(lastGrid);
    else renderReels([['CHERRY','LEMON','ORANGE'],['PLUM','BELL','BAR'],['SEVEN','WILD','SCATTER'],['CHERRY','LEMON','ORANGE'],['PLUM','BELL','BAR']], false);
    $('#spin-btn')?.addEventListener('click', () => spin(false));
    $('#free-btn')?.addEventListener('click', () => spin(true));
    $('#auto-btn')?.addEventListener('click', toggleAuto);
    $('#suggest-btn')?.addEventListener('click', () => {
      const v = $('#suggest-btn')?.dataset?.value;
      if (v) { const i = $('#slot-stake'); if (i) i.value = v; }
    });
    const stakeInput = $('#slot-stake');
    if (stakeInput) stakeInput.addEventListener('input', () => {
      const stake = Number(stakeInput.value) || 0;
      const wl = $('#win-line');
      if (wl) wl.textContent = `المبلغ: ${money(Math.round(stake * 100))} ${DZD}`;
    });
    updateMeta();
    updateSession();
  },
});