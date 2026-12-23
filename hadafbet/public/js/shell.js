/** Everything the pages share: header, menus, slip, live updates and form handling. */
import { $, DEMO, REMOTE, api, groupBy, html, mount, openStream, points, showFlash, toast, visit } from './util.js';
import { SPORTS, byStatus, leagueName, leagueRank, state } from './state.js';
import { closeSlip, initSlip, refreshSlip, renderSlip, slipActions, toggle } from './slip.js';
import { applyMatches } from './matches.js';

export const PAGE = location.pathname.split('/').pop().replace(/\.html$/, '') || 'index';
export const params = new URLSearchParams(location.search);

const NAV = [
  ['index', 'الرئيسية'], ['live', 'مباشر'], ['upcoming', 'القادمة'], ['results', 'النتائج'], ['games', 'الألعاب'], ['referrals', 'الإحالة'],
];
const ICONS = {
  football: html`<path d="M12 7.6 8.2 10.4l1.4 4.4h4.8l1.4-4.4zM12 7.6V3.2M8.2 10.4 4 9M9.6 14.8 7 18.6M14.4 14.8 17 18.6M15.8 10.4 20 9"/>`,
  basketball: html`<path d="M3 12h18M12 3v18M5.8 5.6c3.6 3.4 3.6 9.4 0 12.8M18.2 5.6c-3.6 3.4-3.6 9.4 0 12.8"/>`,
  handball: html`<path d="M4.5 7.5c5 .5 9 4 10 12.5M19.5 7.5c-3 0-6.5 2-8 6M9 3.6c1 2 3.5 4 11.5 5"/>`,
  other: html`<path d="M8 12h8M12 8v8"/>`,
};
const icon = (sport) => html`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/>${ICONS[sport]}</svg>`;

const loginPage = `login.html?next=${encodeURIComponent(`${PAGE}.html${location.search}`)}`; // comes back here afterwards

let page = {};
let data = null;

const link = ([name, label]) => html`<a href="${name}.html" ${(PAGE === name || page.parent === name) && html`aria-current="page"`}>${label}</a>`;

export function renderChrome() {
  mount($('#header'), html`<div class="top"><div class="wrap">
      <a class="logo" href="index.html"><img src="favicon.svg" alt="" width="32" height="32"><span>هدف<b>بت</b></span></a>
      <div class="account">${state.user
        ? html`<a class="balance" href="wallet.html" title="المحفظة"><span id="balance">${points(state.user.balance)}</span> نقطة</a>
          <a class="wide-only" href="bets.html">توقعاتي</a>${state.user.admin && html`<a href="admin.html">الإدارة</a>`}<a href="account.html">حسابي</a><button class="link wide-only" data-action="logout">خروج</button>`
        : html`<a class="btn outline" href="login.html">تسجيل الدخول</a><a class="btn white" href="register.html">إنشاء حساب</a>`}</div>
    </div></div>
    <nav class="menu" aria-label="الرئيسي"><div class="wrap">${NAV.map(link)}</div></nav>`);
  mount($('#notice'), html`<p>${DEMO
    ? 'المباريات والأسعار حقيقية، والنقاط بلا قيمة مالية. حسابك محفوظ في هذا المتصفح فقط.'
    : 'المباريات والأسعار حقيقية، والنقاط افتراضية بلا قيمة مالية.'}
    ${state.mail && state.user && !state.user.verified && PAGE !== 'account' && html`<a href="account.html">أكّد بريدك</a>`}</p>`);
  mount($('#tabbar'), html`${[['index', 'الرئيسية'], ['live', 'مباشر']].map(link)}
    <button data-action="slip-open">القسيمة<span class="slip-count"></span></button>
    ${[['games', 'الألعاب'], state.user ? ['bets', 'توقعاتي'] : ['register', 'حساب جديد']].map(link)}`);
  const menu = $('.menu .wrap');
  const here = $('[aria-current]', menu);
  if (here && menu.scrollWidth > menu.clientWidth) here.scrollIntoView({ block: 'nearest', inline: 'center' });
}

function renderSidebar() {
  const open = [...byStatus('live'), ...byStatus('upcoming')];
  const item = (on, href, label, count, cls = '') => html`<a class="${cls}" href="${href}" ${on && html`aria-current="page"`}><span>${label}</span><b>${count}</b></a>`;
  const [sport, league] = PAGE === 'sport' ? [params.get('sport'), params.get('league')] : [];
  mount($('#sidebar'), html`<h2>الرياضات</h2>
    ${[...groupBy(open, (m) => m.sport)].sort((a, b) => b[1].length - a[1].length).map(([key, list]) => html`
      ${item(sport === key && !league, `sport.html?sport=${key}`, html`${icon(key)}${SPORTS[key]}`, list.length, 'side-sport')}
      ${[...groupBy(list, (m) => m.league)].sort((a, b) => leagueRank(a[0]) - leagueRank(b[0]) || b[1].length - a[1].length).map(([name, l]) => item(league === name, `sport.html?sport=${key}&league=${encodeURIComponent(name)}`, html`<bdi>${leagueName(name)}</bdi>`, l.length))}`)}`);
}

export function draw() {
  if (page.render) mount($('#content'), page.render(data));
  page.after?.(data);
}

/** Loads the page's own data and draws it. */
export async function reload() {
  try {
    data = await page.load?.();
    draw();
  } catch (error) {
    if (error.status === 401) return visit(loginPage);
    mount($('#content'), html`<div class="empty"><p>${error.message}</p><button class="btn" data-action="restart">إعادة المحاولة</button></div>`);
  }
}

export function setBalance(balance) {
  if (!state.user) return;
  state.user.balance = balance;
  $('#balance').textContent = points(balance);
}

/* ---------- live updates ---------- */
let pressed = false;
let waiting = false;
// Redrawing between press and release would swallow the click, so wait.
addEventListener('pointerdown', () => { pressed = true; });
for (const type of ['pointerup', 'pointercancel']) {
  addEventListener(type, () => setTimeout(() => { pressed = false; if (waiting) rebuild(); }));
}
function rebuild() {
  waiting = pressed;
  if (pressed) return;
  renderSidebar();
  if (!page.live) return;
  const focused = document.activeElement?.closest?.('#view .odd')?.dataset;
  draw();
  if (focused) $(`.odd[data-match="${focused.match}"][data-market="${focused.market}"][data-sel="${focused.sel}"]`)?.focus({ preventScroll: true });
}

async function connect(resumed = false) {
  const retry = () => setTimeout(() => connect(true), 3000);
  let stream;
  try {
    stream = await openStream(Boolean(state.user));
  } catch {
    return retry();
  }
  let opened = resumed;
  // Tickets work once, so the browser's own reconnect would come back anonymous.
  if (REMOTE) stream.addEventListener('error', () => { stream.close(); retry(); });
  stream.addEventListener('open', () => {
    if (opened) loadState().then(() => { rebuild(); refreshSlip(); }, () => {}); // reconnected: catch up
    opened = true;
  });
  stream.addEventListener('matches', (event) => {
    const changed = JSON.parse(event.data);
    const moved = applyMatches(changed);
    refreshSlip();
    if (moved) rebuild();
    page.onMatches?.(changed);
  });
  stream.addEventListener('settled', async (event) => {
    const { status, payout, betId } = JSON.parse(event.data);
    toast({ won: `ربح توقعك رقم ${betId}: ${points(payout)} نقطة`, lost: `خسر توقعك رقم ${betId}`, void: `أُلغي توقعك رقم ${betId} وعادت نقاطك` }[status], status === 'won' ? 'good' : '');
    const answer = await api('me').catch(() => null);
    if (answer) setBalance(answer.user.balance);
    if (page.settles) reload();
  });
}

export async function loadState() {
  const answer = await api('state');
  Object.assign(state, { user: answer.user, mail: answer.mail, provider: answer.provider, rules: answer.rules });
  state.matches = new Map(answer.matches.map((m) => [m.id, m]));
}

/** A free server sleeps when idle and needs about a minute to wake up. */
async function firstLoad() {
  const note = setTimeout(() => mount($('#notice'), html`<p>الخادم يستيقظ. قد يستغرق ذلك دقيقة…</p>`), 4000);
  const deadline = Date.now() + (REMOTE ? 90_000 : 0);
  try {
    for (;;) {
      try {
        return await loadState();
      } catch (error) {
        if (Date.now() > deadline || (error.status && error.status < 500)) throw error;
        await new Promise((done) => setTimeout(done, 4000));
      }
    }
  } finally {
    clearTimeout(note);
  }
}

/* ---------- events ---------- */
const actions = {
  ...slipActions,
  pick: (el) => toggle(el.dataset.match, el.dataset.market, el.dataset.sel),
  logout: async () => { await api('logout', {}); visit('index.html'); },
  restart: () => location.reload(),
};

/** Shows an error beside its field, or above the button; null clears both. */
function showFormError(form, error) {
  const general = $('.form-error', form);
  if (general) general.textContent = '';
  for (const el of form.querySelectorAll('[aria-invalid]')) el.removeAttribute('aria-invalid');
  for (const el of form.querySelectorAll('small.bad')) { el.classList.remove('bad'); el.textContent = el.dataset.hint; }
  if (!error) return;
  const input = error.data?.field && $(`#f-${error.data.field}`, form);
  if (!input) return general ? (general.textContent = error.message) : toast(error.message, 'bad');
  const hint = $(`#e-${error.data.field}`, form);
  hint.dataset.hint ??= hint.textContent;
  hint.textContent = error.message;
  hint.classList.add('bad');
  input.setAttribute('aria-invalid', 'true');
  input.focus();
}

document.addEventListener('click', async (event) => {
  const el = event.target.closest('[data-action]');
  if (el && !el.disabled) {
    try { await actions[el.dataset.action]?.(el); } catch (error) { toast(error.message, 'bad'); }
  } else if (event.target === document.body) closeSlip();
});
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') closeSlip(); });
$('#view').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  const button = $('button:not([type])', form);
  if (!button || button.disabled) return;
  button.disabled = true;
  showFormError(form, null);
  try {
    await page.submit(form);
  } catch (error) {
    showFormError(form, error);
  } finally {
    button.disabled = false;
  }
});

/**
 * Starts a page. Options:
 *   auth     'user' = login required, 'guest' = only for visitors without an account
 *   parent   menu item to highlight for a sub-page
 *   load     fetches the page's data; render(data) returns the markup for #content
 *   after    runs after each draw; submit(form) handles the page's forms
 *   live     redraw when matches start, end or appear; onMatches(changed) sees every update
 *   settles  reload when one of the user's bets is settled
 */
export async function start(options = {}) {
  page = options;
  Object.assign(actions, page.actions);
  try {
    await firstLoad();
  } catch (error) {
    mount($('#notice'), html`<p>${error.message} <button class="link" data-action="restart">إعادة المحاولة</button></p>`);
    return;
  }
  if (page.auth === 'user' && !state.user) return location.replace(loginPage);
  if (page.auth === 'guest' && state.user) return location.replace('index.html');
  renderChrome();
  renderSidebar();
  initSlip({
    onPlaced: (user) => { setBalance(user.balance); if (page.settles) reload(); },
    onLoginNeeded: () => visit(loginPage),
  });
  if (page.render) await reload();
  else page.after?.();
  renderSlip();
  showFlash();
  connect();
}
