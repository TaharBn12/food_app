/** Everything the pages share: header, menus, slip, live updates and form handling. */
import { $, $$, DEMO, DZD, REMOTE, api, groupBy, html, money, mount, openStream, showFlash, toast, visit } from './util.js';
import { SITE_DEFAULTS, SPORTS, SPORT_ORDER, byStatus, leagueName, leagueRank, state } from './state.js';
import { closeSlip, initSlip, refreshSlip, renderSlip, slipActions, toggle } from './slip.js';
import { applyMatches } from './matches.js';
import { icon } from './icons.js';
import { toggleFav } from './fav.js';

export const PAGE = location.pathname.split('/').pop().replace(/\.html$/, '') || 'index';
export const params = new URLSearchParams(location.search);

document.body.dataset.page = PAGE;

const NAV = [
  ['index', 'الرئيسية', 'top'], ['live', 'مباشر', 'live'], ['upcoming', 'القادمة', 'upcoming'],
  ['results', 'النتائج', 'results'], ['games', 'الألعاب', 'games'], ['referrals', 'الإحالة', 'referrals'],
];
const loginPage = `login.html?next=${encodeURIComponent(`${PAGE}.html${location.search}`)}`; // comes back here afterwards

let page = {};
let data = null;

const link = ([name, label, sign]) => html`<a href="${name}.html" ${(PAGE === name || page.parent === name) && html`aria-current="page"`}>${icon(sign)}<span>${label}</span></a>`;
const tool = (href, label, sign, cls = '') => html`<a class="round ${cls}" href="${href}" aria-label="${label}" title="${label}">${icon(sign)}</a>`;

export function renderChrome() {
  const { user } = state;
  mount($('#header'), html`<div class="bar">
      <div class="account">${user
        ? html`<a class="balance" href="deposit.html" title="إيداع"><i aria-hidden="true">+</i><span id="balance">${money(user.balance)}</span><small>${DZD}</small></a>`
        : html`<a class="btn primary" href="register.html">إنشاء حساب</a>`}</div>
      <a class="logo" href="index.html"><img src="favicon.svg" alt="" width="30" height="30"><span>هدف<b>بت</b></span></a>
      <div class="tools">${!user && html`<a class="btn" href="login.html">دخول</a>`}${tool('upcoming.html#search', 'بحث', 'search')}
        ${user && html`<a class="round mail" href="messages.html" aria-label="الرسائل${user.unread > 0 ? ` (${user.unread} جديدة)` : ''}" title="الرسائل">${icon('mail')}${user.unread > 0 && html`<b>${user.unread}</b>`}</a>`}
        ${tool('settings.html', 'الإعدادات', 'gear', user ? '' : 'wide-only')}
        ${tool('favorites.html', 'المفضلة', 'star', 'wide-only')}${user && tool('bets.html', 'توقعاتي', 'clock', 'wide-only')}${tool('menu.html', 'القائمة', 'menu', 'wide-only')}</div>
      <nav class="tabs" aria-label="الرئيسي">${NAV.map(link)}</nav></div>`);
  mount($('#notice'), html`${state.site.announcement && html`<p class="announce"><bdi>${state.site.announcement}</bdi></p>`}<p>${DEMO
    ? 'المباريات حقيقية وبعض الأسعار يحسبها الموقع، والأرصدة بالدينار الجزائري. حسابك محفوظ في هذا المتصفح فقط.'
    : 'المباريات حقيقية وبعض الأسعار يحسبها الموقع، والأرصدة بالدينار الجزائري.'}
    ${state.mail && user && !user.verified && PAGE !== 'account' && html`<a href="account.html">أكّد بريدك</a>`}</p>`);
  mount($('#tabbar'), html`${[['index', 'الرئيسية', 'fire'], ['favorites', 'المفضلة', 'star']].map(link)}
    <button data-action="slip-open"><i>${icon('ticket')}</i><span>القسيمة</span><span class="slip-count"></span></button>
    ${[['bets', 'السجل', 'clock'], ['menu', 'القائمة', 'menu']].map(link)}`);
  const tabs = $('.tabs');
  const here = $('[aria-current]', tabs);
  if (here && tabs.scrollWidth > tabs.clientWidth) here.scrollIntoView({ block: 'nearest', inline: 'center' });
}

function renderSidebar() {
  const open = [...byStatus('live'), ...byStatus('upcoming')];
  const item = (on, href, label, count, cls = '') => html`<a class="${cls}" href="${href}" ${on && html`aria-current="page"`}><span>${label}</span><b>${count}</b></a>`;
  const [sport, league] = PAGE === 'sport' ? [params.get('sport'), params.get('league')] : [];
  mount($('#sidebar'), html`<h2>الرياضات</h2>
    ${item(PAGE === 'upcoming', 'upcoming.html', html`${icon('all')}الكل`, open.length, 'side-sport')}
    ${[...groupBy(open, (m) => m.sport)].sort((a, b) => SPORT_ORDER.indexOf(a[0]) - SPORT_ORDER.indexOf(b[0])).map(([key, list]) => html`
      ${item(sport === key && !league, `sport.html?sport=${key}`, html`${icon(key)}${SPORTS[key]}`, list.length, 'side-sport')}
      ${sport === key && [...groupBy(list, (m) => m.league)].sort((a, b) => leagueRank(a[0]) - leagueRank(b[0]) || b[1].length - a[1].length).slice(0, 40).map(([name, l]) => item(league === name, `sport.html?sport=${key}&league=${encodeURIComponent(name)}`, html`<bdi>${leagueName(name)}</bdi>`, l.length))}`)}`);
}

export function draw() {
  if (page.render) {
    // Rows the visitor has swiped stay where they were.
    const swiped = $$('#content [data-swipe]').map((el) => [el.dataset.swipe, el.scrollLeft]).filter(([, at]) => at);
    mount($('#content'), page.render(data));
    for (const [name, at] of swiped) $(`#content [data-swipe="${name}"]`)?.scrollTo({ left: at, behavior: 'instant' });
  }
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

export function setBalance(balance, bonusBalance) {
  if (!state.user) return;
  state.user.balance = balance;
  if (bonusBalance !== undefined) state.user.bonusBalance = bonusBalance;
  $('#balance').textContent = money(balance);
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
    if (opened) loadState().then(() => { rebuild(); refreshSlip(); if (page.events) reload(); }, () => {}); // reconnected: catch up
    opened = true;
  });
  stream.addEventListener('matches', (event) => {
    const changed = JSON.parse(event.data);
    const moved = applyMatches(changed);
    refreshSlip();
    if (moved) rebuild();
    page.onMatches?.(changed);
  });
  for (const [name, handle] of Object.entries(page.events ?? {})) stream.addEventListener(name, (event) => handle(JSON.parse(event.data)));
  stream.addEventListener('site', (event) => {
    state.site = { ...SITE_DEFAULTS, ...JSON.parse(event.data) };
    renderChrome();
    rebuild();
  });
  stream.addEventListener('message', async () => {
    if (!state.user) return;
    const answer = await api('me').catch(() => null);
    if (!answer) return;
    state.user = answer.user;
    renderChrome();
    toast('وصلتك رسالة جديدة', 'good');
    if (PAGE === 'messages' || PAGE === 'support') reload();
  });
  stream.addEventListener('settled', async (event) => {
    const { status, payout, betId } = JSON.parse(event.data);
    toast({ won: `ربح توقعك رقم ${betId}: ${money(payout)} ${DZD}`, lost: `خسر توقعك رقم ${betId}`, void: `أُلغي توقعك رقم ${betId} وعاد مبلغك` }[status], status === 'won' ? 'good' : '');
    const answer = await api('me').catch(() => null);
    if (answer) setBalance(answer.user.balance);
    if (page.settles) reload();
  });
}

export async function loadState() {
  const answer = await api('state');
  Object.assign(state, { user: answer.user, mail: answer.mail, provider: answer.provider, rules: answer.rules });
  state.matches = new Map(answer.matches.map((m) => [m.id, m]));
  state.site = { ...SITE_DEFAULTS, ...answer.site };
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
  fav: (el) => { toggleFav(el); if (page.favs) draw(); },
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
 *   favs     redraw when a star is pressed
 *   live     redraw when matches start, end or appear; onMatches(changed) sees every update
 *   events   extra live events the page listens to, by name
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
  document.body.classList.add('ready');
  renderChrome();
  renderSidebar();
  initSlip({
    onPlaced: (user) => { setBalance(user.balance, user.bonusBalance); if (page.settles) reload(); },
    onLoginNeeded: () => visit(loginPage),
  });
  if (page.render) await reload();
  else page.after?.();
  renderSlip();
  showFlash();
  connect();
}
