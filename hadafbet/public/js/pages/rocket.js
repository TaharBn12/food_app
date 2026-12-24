/** The live crash game. The page is drawn once and then only updated, so inputs keep what is typed. */
import { $, $$, DZD, api, html, money, mount, store, toast } from '../util.js';
import { state } from '../state.js';
import { setBalance, start } from '../shell.js';
import { CRASH, crashPoint, multiplierAt, sha256, timeFor } from '../shared/crash.js';

const SLOTS = [...Array(CRASH.slots).keys()];
const saved = store.read('hb_crash', []);
const panels = SLOTS.map((i) => ({ stake: 100, auto: 2, useAuto: false, repeat: false, ...saved[i], repeatNow: false, queued: false, bet: null, busy: false, since: 0, mode: '' }));
const remember = () => store.write('hb_crash', panels.map(({ stake, auto, useAuto }) => ({ stake, auto, useAuto })));

let round = null; // last state from the server
let receivedAt = 0;
let frame = 0;
let second = false; // the second bet is opened on demand
const x = (n) => `${n.toFixed(2)}×`;
const level = (n) => (n >= 10 ? 'high' : n >= 2 ? 'mid' : '');
const elapsed = () => (round.elapsed ?? 0) + performance.now() - receivedAt;

const PLANE = html`<svg viewBox="0 0 64 40" aria-hidden="true"><path fill="#ff7fb0" d="M13 20 3 4h9l14 15zM30 18l-7-12h7l15 12z"/>
  <path fill="#fff" d="M4 23c0-4 5-5 12-5l34-1c8 0 13 3 13 6s-6 5-13 5H18C9 28 4 26 4 23z"/><path fill="#ff7fb0" d="M27 24 13 39h10l22-14z"/>
  <path fill="#5a1450" d="M50 20h6c2 1 3 2 4 3H50z"/><circle cx="26" cy="22" r="1.8" fill="#5a1450"/><circle cx="33" cy="22" r="1.8" fill="#5a1450"/><circle cx="40" cy="22" r="1.8" fill="#5a1450"/></svg>`;

// Sparks of the explosion: direction, distance and colour.
const SPARKS = Array.from({ length: 18 }, (_, i) => [i * 20 + (i % 3) * 6, 40 + (i % 4) * 16, ['#ffd25a', '#ff8a3d', '#ff4d6d', '#fff'][i % 4]]);

const betForm = (p, i) => html`<form class="crash-bet" data-slot="${i}" novalidate>
  <label class="check"><input type="checkbox" name="useAuto" ${p.useAuto && html`checked`}> اسحب ربحك تلقائيًا عند المضاعف</label>
  <input type="number" inputmode="decimal" name="auto" min="1.01" max="${CRASH.cap}" step="0.01" value="${p.auto}" aria-label="مضاعف السحب التلقائي">
  <label for="stake-${i}">المبلغ (د.ج)</label>
  <input id="stake-${i}" type="number" inputmode="decimal" name="stake" min="10" step="any" value="${p.stake}">
  <label class="check"><input type="checkbox" name="repeatNow" ${p.repeatNow && html`checked`}> العب تلقائيًا كل جولة</label>
  <button class="btn primary wide crash-go"></button>
  <p class="muted win-line"></p></form>`;

const view = () => (state.site.disabledGames.includes('rocket') ? html`<p class="empty box">هذه اللعبة متوقفة مؤقتًا.</p>` : html`<div class="crash">
  <section class="panel game">
    <div class="stage crash-stage"><svg class="curve" viewBox="0 0 400 180" preserveAspectRatio="none" aria-hidden="true"><path class="crash-line"/></svg>
      <span class="crash-plane">${PLANE}</span>
      <span class="crash-boom" aria-hidden="true">${SPARKS.map(([angle, far, color]) => html`<i style="--a:${angle}deg;--d:${far}px;--c:${color}"></i>`)}</span>
      <div class="crash-mid"><output>1.00×</output><p role="status">جارٍ الاتصال…</p><div class="crash-wait"><i></i></div></div></div>
    <div class="crash-past" aria-label="الجولات السابقة"></div>
    ${state.user ? betForm(panels[0], 0) : html`<a class="btn primary wide" href="login.html?next=rocket.html">سجّل الدخول للعب</a>`}
  </section>
  ${state.user && html`<section class="panel game" id="second" ${!second && html`hidden`}><h2>التوقع الثاني</h2>${betForm(panels[1], 1)}</section>
    <button class="btn wide" data-action="second" ${second && html`hidden`}>+ أضف توقعًا ثانيًا</button>`}
  <section class="panel crash-players"></section>
  <section class="panel"><h2>عدالة الجولة</h2><p class="muted">تظهر بصمة كل جولة قبل أن يلعب أحد، وتُكشف بذرتها بعد الانفجار. اضغط على مضاعف سابق للتحقق منه.</p><p class="crash-fair"></p></section></div>`);

/** What the button of a slot does right now. */
function modeOf(p) {
  if (p.bet && round.phase === 'betting') return 'cancel';
  if (p.bet && round.phase === 'flying' && !p.bet.cashed) return 'cash';
  if (p.bet?.cashed && round.phase === 'flying') return 'done';
  if (round.phase === 'betting') return 'bet';
  return p.queued ? 'unqueue' : 'queue';
}

function paintButtons() {
  if (!round) return;
  for (const form of $$('.crash-bet')) {
    const p = panels[form.dataset.slot];
    const button = $('.crash-go', form);
    const mode = modeOf(p);
    if (mode !== p.mode) Object.assign(p, { mode, since: performance.now() });
    button.dataset.mode = mode;
    button.textContent = {
      bet: `العب ${money(p.stake * 100)} ${DZD}`,
      cancel: 'إلغاء',
      cash: p.bet && `اسحب ${money(Math.floor(p.bet.stake * multiplierAt(elapsed())))} ${DZD}`,
      done: p.bet && `سحبت ${money(p.bet.payout)} ${DZD}`,
      queue: 'العب في الجولة التالية',
      unqueue: 'في انتظار الجولة التالية (إلغاء)',
    }[mode];
    const at = p.useAuto ? p.auto : 0;
    $('.win-line', form).textContent = at ? `العائد عند الفوز: ${money(Math.floor(p.stake * at * 100 + 1e-6))} ${DZD}` : 'اسحب يدويًا قبل الانفجار';
  }
}

/** Draws the curve up to `t` ms after take-off and puts the plane on its head. */
function fly(stage, t) {
  const time = Math.max(t, 8000);
  const top = Math.max(multiplierAt(t), 2);
  const at = (s) => [(s / time) * 350, 172 - ((Math.exp(CRASH.growth * s) - 1) / (top - 1)) * 130];
  const line = Array.from({ length: 31 }, (_, i) => at((t * i) / 30).map((v) => v.toFixed(1)).join(' ')).join(' L ');
  $('.crash-line', stage).setAttribute('d', `M ${line}`);
  const [px, py] = at(t);
  const [bx, by] = at(Math.max(0, t - 300));
  // The nose follows the slope as it looks on screen, not in the stretched drawing.
  const angle = t ? Math.atan2((py - by) * (stage.clientHeight / 180), (px - bx) * (stage.clientWidth / 400)) : 0;
  const place = { left: `${px / 4}%`, top: `${py / 1.8}%` };
  Object.assign($('.crash-plane', stage).style, place, { transform: `rotate(${angle}rad)` });
  Object.assign($('.crash-boom', stage).style, place);
}

function draw() {
  const stage = $('.crash-stage');
  if (!stage || !round) return;
  const big = $('output', stage), note = $('p', stage);
  const exploding = stage.classList.contains('boom') && round.phase === 'crashed';
  // Only a crash seen happening explodes, not one already over when the page opened.
  const explode = stage.classList.contains('flying') && round.phase === 'crashed';
  stage.className = `stage crash-stage ${round.phase}${explode || exploding ? ' boom' : ''}`;
  if (round.phase === 'betting') {
    const left = Math.max(0, round.startsIn - (performance.now() - receivedAt));
    note.textContent = `ضع توقعك، الإقلاع بعد ${Math.ceil(left / 1000)}`;
    $('.crash-wait i', stage).style.width = `${(left / CRASH.betting) * 100}%`;
    fly(stage, 0);
  } else if (round.phase === 'crashed') {
    big.textContent = x(round.crash);
    note.textContent = 'انفجرت الطائرة!';
    fly(stage, timeFor(round.crash));
  } else if (round.phase === 'flying') {
    const t = elapsed();
    big.textContent = x(multiplierAt(t));
    note.textContent = '';
    fly(stage, t);
    paintButtons();
  }
}

function animate() {
  draw();
  frame = round && round.phase !== 'crashed' && $('.crash-stage') ? requestAnimationFrame(animate) : 0;
}

function lists() {
  if (!$('.crash')) return;
  mount($('.crash-past'), html`${round.history.map((r) => html`<button type="button" class="${level(r.crash)}" data-action="verify" data-round="${r.round}">${x(r.crash)}</button>`)}`);
  mount($('.crash-players'), html`<h2>لاعبو الجولة (${round.players}) · ${money(round.total)} ${DZD}</h2>${round.bets.length
    ? html`<div class="table-wrap"><table><thead><tr><th>اللاعب</th><th>المبلغ</th><th>المضاعف</th><th>العائد</th></tr></thead><tbody>${round.bets.map((b) => html`<tr class="${b.cashed ? 'out' : ''}"><td><bdi>${b.name}</bdi></td><td>${money(b.stake)} ${DZD}</td><td><bdi dir="ltr">${b.cashed ? x(b.cashed) : '–'}</bdi></td><td>${b.cashed ? `${money(b.payout)} ${DZD}` : '–'}</td></tr>`)}</tbody></table></div>`
    : html`<p class="muted">لا يوجد لاعبون في هذه الجولة بعد.</p>`}`);
  $('.crash-fair').textContent = round.hash ? `بصمة الجولة ${round.round}: ${round.hash}` : '';
}

/** Takes a new state from the server. */
function update(next) {
  const opened = next.phase === 'betting' && (!round || round.round !== next.round);
  if (round && next.round !== round.round) for (const p of panels) p.bet = null;
  round = next;
  receivedAt = performance.now();
  lists();
  paintButtons();
  if (opened && state.user && $('.crash')) {
    panels.forEach((p, i) => {
      if (!p.bet && (p.queued || p.repeatNow)) place(i);
      p.queued = false;
    });
  }
  if (!frame) animate();
}

const mine = (list) => {
  panels.forEach((p, i) => { p.bet = list.find((b) => b.slot === i) ?? null; });
  if (panels[1].bet) showSecond();
};
function showSecond() {
  second = true;
  const box = $('#second');
  if (!box) return;
  box.hidden = false;
  $('[data-action=second]').hidden = true;
}

async function call(i, action, body) {
  const p = panels[i];
  if (p.busy) return;
  p.busy = true;
  try {
    const answer = await api(`crash/${action}`, { slot: i, ...body });
    mine(answer.mine);
    if (answer.balance !== null) setBalance(answer.balance);
  } catch (error) {
    if (action === 'bet') p.repeatNow = false;
    const box = $(`.crash-bet[data-slot="${i}"] [name=repeatNow]`);
    if (box) box.checked = p.repeatNow;
    toast(error.message, 'bad');
  } finally {
    p.busy = false;
    paintButtons();
  }
}
const place = (i) => call(i, 'bet', { stake: panels[i].stake, auto: panels[i].useAuto ? panels[i].auto : null });

const slot = (el) => Number(el.closest('[data-slot]').dataset.slot);
document.querySelector('#view').addEventListener('input', (event) => {
  const el = event.target;
  if (!el.closest('[data-slot]')) return;
  panels[slot(el)][el.name] = el.type === 'checkbox' ? el.checked : Number(el.value);
  remember();
  paintButtons();
});

start({
  parent: 'games',
  load: () => api('crash'),
  render: view,
  after(data) {
    if (!data) return;
    update(data);
    mine(data.mine);
    paintButtons();
  },
  events: {
    crash: update,
    'crash-you': ({ round: id, bet, balance }) => {
      if (round?.round === id && panels[bet.slot].bet) panels[bet.slot].bet = bet;
      setBalance(balance);
      if (bet.cashed) toast(`ربحت ${money(bet.payout)} ${DZD} عند ${x(bet.cashed)}`, 'good');
      paintButtons();
    },
  },
  async submit(form) {
    const i = Number(form.dataset.slot);
    const p = panels[i];
    if (!round) return;
    const mode = modeOf(p);
    // The button has just changed under the finger: a late "cash out" must not become a new bet.
    if (mode === 'queue' && performance.now() - p.since < 700) return;
    if (mode === 'bet') await place(i);
    else if (mode === 'cancel') { p.repeatNow = false; $('[name=repeatNow]', form).checked = false; await call(i, 'cancel'); }
    else if (mode === 'cash') await call(i, 'cashout');
    else if (mode === 'queue') p.queued = true;
    else if (mode === 'unqueue') p.queued = false;
    paintButtons();
  },
  actions: {
    second: () => { showSecond(); paintButtons(); },
    async verify(el) {
      const past = round.history.find((r) => r.round === Number(el.dataset.round));
      if (!past) return;
      const ok = (await sha256(past.seed)) === past.hash && (await crashPoint(past.seed)) === past.crash;
      $('.crash-fair').textContent = `الجولة ${past.round}: ${ok ? '✓ مطابقة' : '✗ غير مطابقة'} · المضاعف ${x(past.crash)} · البذرة ${past.seed} · البصمة ${past.hash}`;
    },
  },
});
