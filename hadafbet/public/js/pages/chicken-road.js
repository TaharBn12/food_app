import { $, $$, DZD, api, html, money, mount, store, toast } from '../util.js';
import { state } from '../state.js';
import { setBalance, start } from '../shell.js';
import { CHANCE_MAX as DEFAULT_CHANCE_MAX, CHANCE_MIN as DEFAULT_CHANCE_MIN, DEFAULT_CHICKEN_ROAD_CONFIG, DIFFICULTIES as DEFAULT_DIFFICULTIES, LANES as DEFAULT_LANES, multipliersFor, payoutFor } from '../shared/chicken-road.js';

const DIFFICULTY_NAMES = { easy: 'سهل', medium: 'متوسط', hard: 'صعب', custom: 'احترافي' };
let config = { ...DEFAULT_CHICKEN_ROAD_CONFIG };
let DIFFICULTIES = buildDifficulties(config);
let CHANCE_MIN = config.chanceMin;
let CHANCE_MAX = config.chanceMax;
let LANES = config.lanes;
function buildDifficulties(c) {
  return Object.fromEntries(Object.entries(c.difficulties).map(([k, v]) => [k, { name: DIFFICULTY_NAMES[k], chance: v }]));
}
function applyConfig(c) {
  config = c;
  DIFFICULTIES = buildDifficulties(c);
  CHANCE_MIN = c.chanceMin;
  CHANCE_MAX = c.chanceMax;
  LANES = c.lanes;
}

let difficulty = store.read('hb_cr_difficulty', 'easy');
if (!Object.hasOwn(DIFFICULTIES, difficulty)) difficulty = 'easy';
let customChance = Number(store.read('hb_cr_chance', 15)) || 15;
let round = null; // last active or finished round from the server
let busy = false;
let lastScrollKey = '';

const chanceOf = (key = difficulty) => (key === 'custom' ? customChance : DIFFICULTIES[key].chance);
const live = () => Boolean(round && round.active);

const HEN = html`<svg viewBox="0 0 64 64" aria-hidden="true">
  <path d="M6 36c4-3 8-3 11 0-3 1-6 4-7 8-3 0-5-3-4-8Z" fill="#e9e2d0"/>
  <path d="M14 30c2-4 6-6 10-6-2 3-3 6-2 9-3 0-6-1-8-3Z" fill="#f4eee0"/>
  <ellipse cx="31" cy="37" rx="17" ry="13" fill="#fff" stroke="#d8cfba" stroke-width="1.5"/>
  <ellipse cx="27" cy="39" rx="8" ry="6" fill="#efe7d3"/>
  <path d="M36 24c1-4 4-6 8-6s7 3 7 7-3 7-8 7c-5 0-8-3-8-8Z" fill="#fff" stroke="#d8cfba" stroke-width="1.5"/>
  <path d="M40 18c0-3 2-4 3-3 0-3 3-4 4-2 1-3 4-2 4 1 3-1 4 2 2 4-3 2-9 3-13 0Z" fill="#e8402f"/>
  <path d="M51 22l9 2-9 3Z" fill="#ffa51f"/>
  <circle cx="46" cy="21" r="1.7" fill="#1a1a1a"/>
  <path d="M50 27c2 0 3 1 2 3-2 1-4-1-2-3Z" fill="#e8402f"/>
  <path d="M26 50v6m0 0h-4m4 0h4M36 50v6m0 0h-4m4 0h4" stroke="#ff9a1f" stroke-width="2.5" stroke-linecap="round" fill="none"/>
</svg>`;

const PAINT = ['#e84c4c', '#f0a020', '#3b82f6', '#8b5cf6', '#14b8a6', '#ef6aa0'];

const car = (color) => html`<svg viewBox="0 0 64 40" aria-hidden="true">
  <ellipse cx="32" cy="36" rx="26" ry="3" fill="rgba(0,0,0,.25)"/>
  <path d="M12 21 19 9h16l8 12Z" fill="${color}"/>
  <path d="M21 11h12l5.5 9H18.5Z" fill="#bfe6ff"/>
  <rect x="3" y="19" width="58" height="15" rx="6" fill="${color}"/>
  <rect x="3" y="27" width="58" height="7" rx="3.5" fill="rgba(0,0,0,.18)"/>
  <rect x="53" y="22" width="6" height="4" rx="2" fill="#ffe57a"/>
  <circle cx="16" cy="33" r="6.5" fill="#161a22"/><circle cx="16" cy="33" r="2.8" fill="#cfd5de"/>
  <circle cx="47" cy="33" r="6.5" fill="#161a22"/><circle cx="47" cy="33" r="2.8" fill="#cfd5de"/>
</svg>`;

const truck = (color) => html`<svg viewBox="0 0 64 40" aria-hidden="true">
  <ellipse cx="32" cy="36" rx="28" ry="3" fill="rgba(0,0,0,.25)"/>
  <rect x="2" y="8" width="38" height="23" rx="3" fill="#f2f5fa"/>
  <rect x="2" y="17" width="38" height="4" fill="${color}"/>
  <path d="M40 15h11l9 9v7H40Z" fill="${color}"/>
  <path d="M43 17h6l6 6h-12Z" fill="#bfe6ff"/>
  <rect x="58" y="25" width="4" height="4" rx="1" fill="#ffe57a"/>
  <circle cx="13" cy="32" r="6.5" fill="#161a22"/><circle cx="13" cy="32" r="2.8" fill="#cfd5de"/>
  <circle cx="50" cy="32" r="6.5" fill="#161a22"/><circle cx="50" cy="32" r="2.8" fill="#cfd5de"/>
</svg>`;

const vehicle = (lane) => {
  const color = PAINT[(lane - 1) % PAINT.length];
  return lane % 3 === 0 ? truck(color) : car(color);
};

const view = () => {
  if (state.site.disabledGames.includes('chicken-road')) return html`<p class="empty box">هذه اللعبة متوقفة مؤقتًا.</p>`;
  return html`<div class="chicken-road">
    <div class="slots-bg" aria-hidden="true"></div>
    <div class="cr-head">
      <div class="cr-logo" dir="ltr"><span class="cr-logo-hen">🐔</span>CHICKEN <b>ROAD</b></div>
      <span class="cr-badge" dir="ltr">RTP ${Math.round(config.rtp * 100)}%</span>
    </div>
    <section class="cr-stage">
      <div class="cr-road" id="cr-road" dir="ltr"></div>
      <p id="cr-result" role="status">${state.user ? 'اختر المستوى والمبلغ ثم اضغط ابدأ' : 'سجّل الدخول للعب'}</p>
    </section>
    <div class="cr-controls">
      <div class="cr-diffs">${Object.entries(DIFFICULTIES).map(([key, d]) => html`<button type="button" class="btn cr-diff" data-diff="${key}" aria-pressed="${key === difficulty}"><span>${d.name}</span><small dir="ltr">${key === 'custom' ? `${CHANCE_MIN}-${CHANCE_MAX}%` : `${d.chance}%`}</small></button>`)}</div>
      <label for="cr-chance" class="cr-custom" ${difficulty !== 'custom' && html`hidden`}>نسبة الاصطدام لكل طريق %</label>
      <input id="cr-chance" type="number" inputmode="numeric" min="${CHANCE_MIN}" max="${CHANCE_MAX}" step="1" value="${customChance}" ${difficulty !== 'custom' && html`hidden`}>
      <div class="cr-stake-row">
        <label for="cr-stake">المبلغ (د.ج)</label>
        <input id="cr-stake" type="number" inputmode="decimal" min="10" step="any" value="${store.read('hb_cr_stake', 100)}">
      </div>
      <div class="cr-actions">
        <button class="btn primary" id="cr-start" type="button">${state.user ? 'ابدأ' : 'دخول'}</button>
        <button class="btn" id="cr-step" type="button" disabled>تقدّم</button>
        <button class="btn cr-cash" id="cr-cash" type="button" disabled>اسحب الأرباح</button>
      </div>
    </div>
    <section class="panel">
      <h2>القواعد</h2>
      <ul>
        <li>ابدأ الجولة ثم اعبر الطريق طريقًا بعد طريق. لكل طريق احتمال اصطدام ثابت.</li>
        <li>بعد كل طريق ناجح يرتفع المضاعف.</li>
        <li>اسحب أرباحك في أي وقت بعد عبور طريق واحد على الأقل.</li>
        <li>إذا اصطدمت تخسر مبلغ الجولة.</li>
        <li>المستويات: سهل 12%، متوسط 20%، صعب 32%. في «احترافي» تختار نسبة الاصطدام بين ${CHANCE_MIN}% و ${CHANCE_MAX}%.</li>
        <li>الحد الأدنى 10 د.ج. العائد النظري نحو 98%.</li>
      </ul>
      <p class="muted">اللعب للترفيه. ضع حدودًا لنفسك.</p>
    </section>
  </div>`;
};

/** The road strip: start at position 0, then one lane per step. */
function roadHtml() {
  const multipliers = round?.multipliers ?? multipliersFor(chanceOf(), config.lanes, config.rtp);
  const step = round?.step ?? 0;
  const hitAt = round && !round.active && round.result === 'lost' ? round.hitAt : null;
  const henLane = !hitAt && step >= 1 && (round?.active || round?.result === 'cashed') ? step : 0;
  const cells = [];
  for (let lane = 1; lane <= multipliers.length; lane++) {
    const crossed = lane <= step && lane !== hitAt;
    const current = lane === henLane;
    const hit = lane === hitAt;
    const dim = Boolean(round && !round.active) && lane > step && !hit;
    const cls = ['cr-lane', crossed && 'crossed', current && 'current', hit && 'hit', dim && 'dim'].filter(Boolean).join(' ');
    cells.push(html`<div class="${cls}" data-lane="${lane}">
      <span class="cr-mult" dir="ltr">×${multipliers[lane - 1].toFixed(2)}</span>
      <div class="cr-vehicle">${vehicle(lane)}</div>
      ${hit && html`<span class="cr-boom" aria-hidden="true">💥</span>`}
      ${current && html`<div class="cr-hen" aria-hidden="true">${HEN}</div>`}
    </div>`);
  }
  const henAtStart = henLane === 0;
  return html`<div class="cr-start" aria-hidden="true">${henAtStart ? html`<div class="cr-hen">${HEN}</div>` : html`<span class="cr-flag">🏁</span>`}</div>${cells}<div class="cr-end" aria-hidden="true"><span class="cr-goal">🏁</span></div>`;
}

function scrollToHen(road) {
  const cur = road.querySelector('.cr-lane.current');
  if (!cur) { lastScrollKey = ''; return; }
  const key = cur.dataset.lane;
  if (key === lastScrollKey) return;
  lastScrollKey = key;
  const left = cur.offsetLeft - road.clientWidth / 2 + cur.clientWidth / 2;
  road.scrollTo({ left: Math.max(0, left), behavior: 'smooth' });
}

function paint() {
  const road = $('#cr-road');
  if (!road) return;
  mount(road, roadHtml());
  scrollToHen(road);
  const active = live();
  const result = $('#cr-result');
  for (const b of $$('.cr-diff')) b.disabled = busy || active;
  const custom = difficulty === 'custom';
  $('#cr-chance').hidden = !custom;
  $('.cr-custom').hidden = !custom;
  const startBtn = $('#cr-start');
  const stepBtn = $('#cr-step');
  const cashBtn = $('#cr-cash');
  if (startBtn) { startBtn.disabled = busy || active; startBtn.textContent = state.user ? 'ابدأ' : 'دخول'; }
  if (stepBtn) stepBtn.disabled = busy || !active;
  if (cashBtn) {
    cashBtn.disabled = busy || !active || round.step < 1;
    const gain = active && round.step >= 1 ? payoutFor(round.stake, round.multipliers[round.step - 1]) : null;
    cashBtn.textContent = gain === null ? 'اسحب الأرباح' : `اسحب ${money(Math.min(gain, 100_000_000))} ${DZD}`;
  }
  if (!result) return;
  if (active) {
    result.className = '';
    result.textContent = round.step === 0
      ? `المبلغ ${money(round.stake)} ${DZD}. احتمال الاصطدام ${round.chance}%. اضغط تقدّم`
      : `عبرت ${round.step} طريق. المضاعف الحالي ×${round.multipliers[round.step - 1].toFixed(2)}`;
  } else if (round && round.result === 'lost') {
    result.className = 'lost';
    result.textContent = `اصطدمت في الطريق ${round.hitAt}. خسرت ${money(round.stake)} ${DZD}`;
  } else if (round && round.result) {
    result.className = 'won';
    result.textContent = round.result === 'crossed'
      ? `عبرت الطريق كاملًا! ربحت ${money(round.payout)} ${DZD}`
      : `سحبت عند ×${round.multipliers[round.step - 1].toFixed(2)}. ربحت ${money(round.payout)} ${DZD}`;
  }
}

async function call(action, body = {}) {
  if (busy) return;
  if (state.site.disabledGames.includes('chicken-road')) return;
  busy = true;
  paint();
  try {
    const res = await api(`chicken-road/${action}`, body);
    round = res.round;
    setBalance(res.balance);
    if (round && !round.active) toast(
      round.result === 'lost' ? `خسرت ${money(round.stake)} ${DZD}` : `ربحت ${money(round.payout)} ${DZD}`,
      round.result === 'lost' ? 'bad' : 'good',
    );
  } catch (error) {
    toast(error.message, 'bad');
  } finally {
    busy = false;
    paint();
  }
}

function startRound() {
  if (!state.user) { location.href = 'login.html?next=chicken-road.html'; return; }
  const stake = Number($('#cr-stake')?.value) || 0;
  store.write('hb_cr_stake', stake);
  const body = { stake, difficulty };
  if (difficulty === 'custom') {
    const chance = Math.round(Number($('#cr-chance')?.value));
    if (!Number.isInteger(chance) || chance < CHANCE_MIN || chance > CHANCE_MAX) { toast(`نسبة الاصطدام بين ${CHANCE_MIN}% و ${CHANCE_MAX}%`, 'bad'); return; }
    customChance = chance;
    store.write('hb_cr_chance', chance);
    body.chance = chance;
  }
  call('start', body);
}

start({
  parent: 'games',
  load: async () => {
    try {
      const cfg = await api('chicken-road/config');
      if (cfg?.config) applyConfig(cfg.config);
    } catch { /* keep defaults */ }
    if (!state.user) return { round: null };
    try {
      const res = await api('chicken-road/state');
      round = res.round;
      if (res.balance != null) setBalance(res.balance);
    } catch { /* keep defaults */ }
    return { round };
  },
  render: view,
  after() {
    paint();
    $('#cr-start')?.addEventListener('click', startRound);
    $('#cr-step')?.addEventListener('click', () => call('step'));
    $('#cr-cash')?.addEventListener('click', () => call('cashout'));
    for (const b of $$('.cr-diff')) b.addEventListener('click', () => {
      if (live()) return;
      difficulty = b.dataset.diff;
      store.write('hb_cr_difficulty', difficulty);
      for (const other of $$('.cr-diff')) other.setAttribute('aria-pressed', String(other === b));
      paint();
    });
    $('#cr-chance')?.addEventListener('input', (event) => {
      const value = Math.round(Number(event.target.value));
      if (Number.isInteger(value) && value >= CHANCE_MIN && value <= CHANCE_MAX) {
        customChance = value;
        store.write('hb_cr_chance', value);
        if (!live()) paint();
      }
    });
  },
});
