/** Full-screen player: provider casino games and the built-in Phaser video slot. */
import { $, DZD, api, html, money, mount, store, toast } from '../util.js';
import { icon } from '../icons.js';

const BUILTIN_SLOTS = 'phaser-slots';
const DEMO_CREDIT = 100_000; // 1000 DZD in hundredths

const params = new URLSearchParams(location.search);
const gameCode = (params.get('game') || '').trim().slice(0, 80);
const gameName = (params.get('name') || gameCode || 'اللعبة').trim().slice(0, 60);
let demo = params.get('demo') === '1';
const favorites = new Set(store.read('hb_fav_games', []).filter((code) => typeof code === 'string'));
let user = null;
let realBalance = 0;
let demoBalance = DEMO_CREDIT;
let lastCoin = 10;
let lastLines = 1;
let barBound = false;
let slotsBridgeBound = false;

const frame = $('#gameFrame');
const bar = $('#player-bar');
const status = $('#player-status');
const isFav = () => favorites.has(gameCode);
const isSlots = () => gameCode === BUILTIN_SLOTS;
const isMobile = () => /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || matchMedia('(max-width: 700px)').matches;
const shownBalance = () => (demo ? demoBalance : realBalance);

function updateBalance() {
  const el = $('#p-balance');
  if (el) el.textContent = money(shownBalance());
}

function renderBar() {
  if (!bar) return;
  mount(bar, html`<a class="player-btn" href="casino.html" aria-label="رجوع إلى الكازينو" title="رجوع">${icon('back')}</a>
    <a class="player-balance" href="deposit.html" title="إيداع"><i aria-hidden="true">+</i><span id="p-balance">${user ? money(shownBalance()) : '—'}</span><small>${DZD}</small></a>
    <div class="player-tools">
      <button class="player-btn player-demo" id="demo-btn" type="button" aria-pressed="${demo}" title="الوضع التجريبي">DEMO</button>
      <button class="player-btn player-fav" id="fav-btn" type="button" aria-pressed="${isFav()}" aria-label="المفضلة: ${gameName}" title="المفضلة">${icon('star')}</button>
      <button class="player-btn" id="fs-btn" type="button" aria-pressed="false" aria-label="ملء الشاشة" title="ملء الشاشة">${icon('fullscreen')}</button>
    </div>`);
  document.body.classList.toggle('player-demo-mode', demo);
}

function bindBar() {
  if (barBound) return;
  barBound = true;
  bar.addEventListener('click', async (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.id === 'demo-btn') {
      demo = !demo;
      button.setAttribute('aria-pressed', String(demo));
      document.body.classList.toggle('player-demo-mode', demo);
      toast(demo ? 'الوضع التجريبي: مال وهمي بلا خصم من رصيدك' : 'الوضع الحقيقي: اللعب من رصيدك', demo ? '' : 'good');
      updateBalance();
      if (isSlots()) sendSlotsInit();
      else launch();
    } else if (button.id === 'fav-btn') {
      if (isFav()) favorites.delete(gameCode); else favorites.add(gameCode);
      store.write('hb_fav_games', [...favorites].slice(-100));
      button.setAttribute('aria-pressed', String(isFav()));
    } else if (button.id === 'fs-btn') {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await $('#player').requestFullscreen();
      } catch {
        toast('ملء الشاشة غير متاح في هذا المتصفح', 'bad');
      }
    }
  });
  document.addEventListener('fullscreenchange', () => {
    const on = Boolean(document.fullscreenElement);
    $('#fs-btn')?.setAttribute('aria-pressed', String(on));
    $('#fs-btn')?.setAttribute('aria-label', on ? 'إخفاء ملء الشاشة' : 'ملء الشاشة');
    $('#fs-btn')?.setAttribute('title', on ? 'إخفاء ملء الشاشة' : 'ملء الشاشة');
  });
}

function showLoading() {
  mount(status, html`<div class="player-loading">
    <div class="player-spinner" aria-hidden="true"></div>
    <h2>${gameName}</h2>
    <p class="muted">جارٍ فتح اللعبة…</p>
    <div class="player-progress" aria-hidden="true"></div>
  </div>`);
  status.hidden = false;
}

function showError(message) {
  frame.removeAttribute('src');
  mount(status, html`<div class="player-message">
    <h2>${gameName}</h2>
    <p>${message}</p>
    <button class="btn primary" id="retry-btn" type="button">إعادة المحاولة</button>
    <a class="btn" href="casino.html">العودة إلى الكازينو</a>
  </div>`);
  status.hidden = false;
  $('#retry-btn')?.addEventListener('click', launch);
}

/* ---------- built-in Phaser video slot (iframe + postMessage bridge) ---------- */

function sendSlotsInit() {
  frame.contentWindow?.postMessage({
    source: 'hadafbet-parent',
    type: 'init',
    balance: shownBalance(),
    coin: lastCoin,
    lines: lastLines,
    demo,
  }, location.origin);
}

function bindSlotsBridge() {
  if (slotsBridgeBound) return;
  slotsBridgeBound = true;
  window.addEventListener('message', async (event) => {
    if (event.source !== frame.contentWindow) return;
    if (event.origin !== location.origin) return;
    const data = event.data;
    if (!data || data.source !== 'hadafbet-slots') return;
    if (data.type === 'ready') sendSlotsInit();
    else if (data.type === 'spin') await handleSlotsSpin(Number(data.id), Number(data.coin), Number(data.lines));
  });
  frame.addEventListener('load', () => {
    if (frame.getAttribute('src')) sendSlotsInit();
  }, { once: true });
}

async function handleSlotsSpin(id, rawCoin, rawLines) {
  const coin = Math.trunc(rawCoin);
  const lines = Math.trunc(rawLines);
  if (Number.isFinite(coin) && coin > 0) lastCoin = coin;
  if (Number.isFinite(lines) && lines > 0) lastLines = lines;
  const reply = (payload) => frame.contentWindow?.postMessage(
    { source: 'hadafbet-parent', type: 'result', id, ...payload },
    location.origin,
  );
  try {
    if (demo) {
      const stake = coin * lines * 100;
      if (!Number.isFinite(stake) || stake <= 0) throw new Error('قيمة غير صالحة');
      if (demoBalance < stake) throw new Error('رصيد التجربة غير كافٍ');
      const result = await api('casino-slots/spin', { coin, lines, demo: true });
      demoBalance = demoBalance - stake + (result.payout || 0);
      updateBalance();
      reply({ result: { ...result, balance: demoBalance } });
    } else {
      const result = await api('casino-slots/spin', { coin, lines });
      realBalance = result.balance;
      if (user) user.balance = result.balance;
      updateBalance();
      reply({ result: { ...result, balance: result.balance } });
    }
  } catch (error) {
    toast(error.message || 'تعذر تنفيذ الدورة', 'bad');
    reply({ error: error.message || 'SPIN FAILED' });
  }
}

async function launch() {
  if (!gameCode) return showError('لم تُحدَّد اللعبة. ارجع إلى الكازينو واختر لعبة.');
  if (isSlots()) {
    showLoading();
    bindSlotsBridge();
    if (!frame.getAttribute('src')) frame.src = 'games/phaser-slots/index.html';
    return;
  }
  showLoading();
  try {
    const result = await api('casino/launch', {
      gameCode,
      platform: isMobile() ? 'GPL_MOBILE' : 'GPL_DESKTOP',
      demo,
    });
    if (!result?.url) throw new Error('تعذر فتح اللعبة. حاول مرة أخرى.');
    frame.src = result.url;
  } catch (error) {
    showError(error.message || 'تعذر فتح اللعبة. حاول مرة أخرى.');
  }
}

async function refreshBalance() {
  if (demo || document.hidden || !user) return;
  try {
    const answer = await api('me');
    if (!answer?.user) return;
    user = answer.user;
    realBalance = user.balance;
    updateBalance();
  } catch { /* keep the last shown balance */ }
}

async function boot() {
  if (!gameCode) {
    renderBar();
    bindBar();
    showError('لم تُحدَّد اللعبة. ارجع إلى الكازينو واختر لعبة.');
    return;
  }
  try {
    const answer = await api('me');
    user = answer.user;
    realBalance = user.balance;
  } catch (error) {
    if (error.status === 401) {
      location.replace(`login.html?next=${encodeURIComponent(`play.html${location.search}`)}`);
      return;
    }
    renderBar();
    bindBar();
    showError(error.message);
    return;
  }
  renderBar();
  bindBar();
  frame.addEventListener('load', () => {
    if (!frame.getAttribute('src')) return;
    status.hidden = true;
    refreshBalance();
  });
  setInterval(refreshBalance, 15_000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshBalance(); });
  addEventListener('focus', refreshBalance);
  launch();
}

boot();
