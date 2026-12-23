/** The live crash game. The page is drawn once and then only updated, so inputs keep what is typed. */
import { $, $$, api, html, mount, points, store, toast } from '../util.js';
import { state } from '../state.js';
import { prefs } from '../prefs.js';
import { setBalance, start } from '../shell.js';
import { CRASH, crashPoint, multiplierAt, sha256 } from '../shared/crash.js';

const SLOTS = [...Array(CRASH.slots).keys()];
const saved = store.read('hb_crash', []);
const panels = SLOTS.map((i) => ({ stake: 100, auto: 2, useAuto: false, repeat: false, ...saved[i], repeatNow: false, queued: false, bet: null, busy: false, since: 0, mode: '' }));
const remember = () => store.write('hb_crash', panels.map(({ stake, auto, useAuto }) => ({ stake, auto, useAuto })));

let round = null; // last state from the server
let receivedAt = 0;
let frame = 0;
const x = (n) => `${n.toFixed(2)}×`;
const level = (n) => (n >= 10 ? 'high' : n >= 2 ? 'mid' : '');
const elapsed = () => (round.elapsed ?? 0) + performance.now() - receivedAt;

const SHIP = html`<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M21.5 2.5c-5 0-9 2.2-11.7 6.1L5.6 9 3 13l4.2.6 3.2 3.2L11 21l4-2.6.4-4.2c3.9-2.7 6.1-6.7 6.1-11.7zM15.5 10a1.8 1.8 0 1 1 0-3.6 1.8 1.8 0 0 1 0 3.6zM6 15.5c-2 .5-3 2.5-3.2 5.7 3.2-.2 5.2-1.2 5.7-3.2z"/></svg>`;

const panelView = (p, i) => html`<form class="panel crash-bet" data-slot="${i}" novalidate>
  <div class="row"><button type="button" class="btn" data-action="step" data-by="-10" aria-label="إنقاص">−</button>
    <input type="number" inputmode="decimal" name="stake" min="10" step="any" value="${p.stake}" aria-label="المبلغ ${i + 1}">
    <button type="button" class="btn" data-action="step" data-by="10" aria-label="زيادة">+</button></div>
  <button class="crash-go"></button>
  <div class="row quick">${prefs.stakes.map((n) => html`<button type="button" class="btn" data-action="quick" data-value="${n}">${n}</button>`)}</div>
  <div class="row options"><label><input type="checkbox" name="repeatNow" ${p.repeatNow && html`checked`}> كل جولة</label>
    <label><input type="checkbox" name="useAuto" ${p.useAuto && html`checked`}> سحب عند</label>
    <input type="number" inputmode="decimal" name="auto" min="1.01" max="${CRASH.cap}" step="0.01" value="${p.auto}" aria-label="مضاعف السحب التلقائي ${i + 1}"></div></form>`;

const view = () => (state.site.disabledGames.includes('rocket') ? html`<p class="empty box">هذه اللعبة متوقفة مؤقتًا.</p>` : html`<div class="crash">
  <div class="crash-past" aria-label="الجولات السابقة"></div>
  <div class="crash-stage"><svg class="curve" viewBox="0 0 400 230" preserveAspectRatio="none" aria-hidden="true"><path class="crash-area"/><path class="crash-line"/></svg>
    <span class="crash-ship">${SHIP}</span>
    <div class="crash-mid"><output>1.00×</output><p role="status">جارٍ الاتصال…</p><div class="crash-wait"><i></i></div></div></div>
  ${state.user ? panels.map(panelView) : html`<a class="btn primary wide" href="login.html?next=rocket.html">سجّل الدخول للعب</a>`}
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
      bet: `العب ${points(p.stake * 100)}`,
      cancel: 'إلغاء',
      cash: p.bet && `اسحب ${points(Math.floor(p.bet.stake * multiplierAt(elapsed())))}`,
      done: p.bet && `سحبت ${points(p.bet.payout)}`,
      queue: 'العب في الجولة التالية',
      unqueue: 'في انتظار الجولة التالية (إلغاء)',
    }[mode];
  }
}

function draw() {
  const stage = $('.crash-stage');
  if (!stage || !round) return;
  const big = $('output', stage), note = $('p', stage);
  stage.className = `crash-stage ${round.phase}`;
  if (round.phase === 'betting') {
    const left = Math.max(0, round.startsIn - (performance.now() - receivedAt));
    note.textContent = `ضع توقعك، الانطلاق بعد ${Math.ceil(left / 1000)}`;
    $('.crash-wait i').style.width = `${(left / CRASH.betting) * 100}%`;
  } else if (round.phase === 'crashed') {
    big.textContent = x(round.crash);
    note.textContent = 'انفجر!';
  } else if (round.phase === 'flying') {
    const t = elapsed();
    const m = multiplierAt(t);
    big.textContent = x(m);
    note.textContent = '';
    const time = Math.max(t, 8000), top = Math.max(m, 2);
    const at = (s) => [(s / time) * 360, 225 - ((Math.exp(CRASH.growth * s) - 1) / (top - 1)) * 185];
    const line = Array.from({ length: 31 }, (_, i) => at((t * i) / 30).map((v) => v.toFixed(1)).join(' ')).join(' L ');
    const [px, py] = at(t);
    $('.crash-line', stage).setAttribute('d', `M ${line}`);
    $('.crash-area', stage).setAttribute('d', `M ${line} L ${px.toFixed(1)} 230 L 0 230 Z`);
    Object.assign($('.crash-ship', stage).style, { left: `${px / 4}%`, top: `${(py / 230) * 100}%` });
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
  mount($('.crash-players'), html`<h2>لاعبو الجولة (${round.players}) · ${points(round.total)} نقطة</h2>${round.bets.length
    ? html`<div class="table-wrap"><table><thead><tr><th>اللاعب</th><th>المبلغ</th><th>المضاعف</th><th>العائد</th></tr></thead><tbody>${round.bets.map((b) => html`<tr class="${b.cashed ? 'out' : ''}"><td><bdi>${b.name}</bdi></td><td>${points(b.stake)}</td><td><bdi dir="ltr">${b.cashed ? x(b.cashed) : '–'}</bdi></td><td>${b.cashed ? points(b.payout) : '–'}</td></tr>`)}</tbody></table></div>`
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

const mine = (list) => panels.forEach((p, i) => { p.bet = list.find((b) => b.slot === i) ?? null; });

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
function setStake(el, value) {
  const i = slot(el);
  panels[i].stake = Math.min(50_000, Math.max(10, value));
  $(`.crash-bet[data-slot="${i}"] [name=stake]`).value = panels[i].stake;
  remember();
  paintButtons();
}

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
      if (bet.cashed) toast(`ربحت ${points(bet.payout)} نقطة عند ${x(bet.cashed)}`, 'good');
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
    step: (el) => setStake(el, panels[slot(el)].stake + Number(el.dataset.by)),
    quick: (el) => setStake(el, Number(el.dataset.value)),
    async verify(el) {
      const past = round.history.find((r) => r.round === Number(el.dataset.round));
      if (!past) return;
      const ok = (await sha256(past.seed)) === past.hash && (await crashPoint(past.seed)) === past.crash;
      $('.crash-fair').textContent = `الجولة ${past.round}: ${ok ? '✓ مطابقة' : '✗ غير مطابقة'} · المضاعف ${x(past.crash)} · البذرة ${past.seed} · البصمة ${past.hash}`;
    },
  },
});
