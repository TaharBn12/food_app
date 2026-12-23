import { $, BASE, DEMO, REMOTE, api, groupBy, html, mount, openStream, pathOf, points, routeOf, toast } from './util.js';
import { SPORTS, byStatus, state } from './state.js';
import { closeSlip, initSlip, refreshSlip, renderSlip, slipActions, toggle } from './slip.js';
import { applyMatches, extendChart, homeView, liveView, loadMatch, matchView, resultsView, upcomingView } from './matches.js';
import { gameView, gamesView, playGame, updateGameForm } from './games.js';
import { betsView, loginView, referralsView, registerView, rememberInvite, showFormError, walletView } from './account.js';

const view = $('#view');

// live: redraw when matches start, end or appear. settles: reload when a bet is settled.
const ROUTES = [
  [/^\/$/, { title: 'الرئيسية', render: homeView, live: true }],
  [/^\/live$/, { title: 'مباشر', render: liveView, live: true }],
  [/^\/upcoming$/, { title: 'القادمة', render: upcomingView, live: true }],
  [/^\/results$/, { title: 'النتائج', render: resultsView, live: true }],
  [/^\/match\/([\w-]+)$/, { title: 'المباراة', load: loadMatch, render: matchView, live: true }],
  [/^\/games$/, { title: 'الألعاب', render: gamesView }],
  [/^\/games\/(\w+)$/, { title: 'الألعاب', render: (_, id) => gameView(id), after: updateGameForm }],
  [/^\/bets$/, { title: 'توقعاتي', auth: true, load: () => api('bets'), render: betsView, settles: true }],
  [/^\/wallet$/, { title: 'المحفظة', auth: true, load: () => api('wallet'), render: (data) => walletView(data, state.user), settles: true }],
  [/^\/referrals$/, { title: 'الإحالة', auth: true, load: () => api('referrals'), render: referralsView }],
  [/^\/login$/, { title: 'تسجيل الدخول', guest: true, render: loginView }],
  [/^\/register$/, { title: 'إنشاء حساب', guest: true, render: registerView }],
];
const NAV = [['/', 'الرئيسية'], ['/live', 'مباشر'], ['/upcoming', 'القادمة'], ['/results', 'النتائج'], ['/games', 'الألعاب'], ['/referrals', 'الإحالة']];

let current = { route: {}, data: null, param: null };
let navigation = 0;
let afterLogin = null;

const link = ([href, name]) => html`<a href="${href}" ${routeOf(location.pathname) === href && html`aria-current="page"`}>${name}</a>`;

function renderChrome() {
  mount($('#header'), html`<div class="bar">
    <a class="logo" href="/"><img src="${BASE}favicon.svg" alt="" width="30" height="30">هدف بت</a>
    <nav aria-label="الرئيسي">${NAV.map(link)}</nav>
    <div class="account">${state.user ? html`<a class="balance" href="/wallet" title="المحفظة"><span id="balance">${points(state.user.balance)}</span> نقطة</a>
        <a class="wide-only" href="/bets">توقعاتي</a><button class="link" data-action="logout">خروج</button>`
      : !DEMO && html`<a class="btn ghost" href="/login">دخول</a><a class="btn accent" href="/register">حساب جديد</a>`}</div></div>`);
  mount($('#notice'), html`<p>${DEMO
    ? 'نسخة عرض: المباريات والنتائج والأسعار محاكاة ووقتها مُسرَّع. الحسابات والتوقعات تُفتح عند تشغيل الخادم.'
    : state.provider.simulated ? 'وضع تجريبي: المباريات والنتائج والأسعار محاكاة، ووقت اللعب مُسرَّع. النقاط بلا قيمة مالية.'
    : 'النقاط افتراضية بلا قيمة مالية.'}</p>`);
  mount($('#tabbar'), html`${[['/', 'الرئيسية'], ['/live', 'مباشر']].map(link)}
    <button data-action="slip-open">القسيمة<span class="slip-count"></span></button>
    ${[state.user ? ['/bets', 'توقعاتي'] : ['/games', 'الألعاب'], ['/referrals', 'الإحالة']].map(link)}`);
  $('#header [aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function renderSidebar() {
  const open = [...byStatus('live', { filter: false }), ...byStatus('upcoming', { filter: false })];
  const item = (on, attrs, name, count) => html`<button class="side-item ${on ? 'on' : ''}" ${attrs}>${name} <b>${count}</b></button>`;
  const sports = [...groupBy(open, (m) => m.sport)].sort((a, b) => b[1].length - a[1].length);
  mount($('#sidebar'), html`${item(!state.sport, html`data-action="filter-clear"`, 'كل الرياضات', open.length)}
    ${sports.map(([sport, list]) => html`<div class="side-group">
      ${item(state.sport === sport && !state.league, html`data-action="filter" data-top data-sport="${sport}"`, SPORTS[sport], list.length)}
      ${[...groupBy(list, (m) => m.league)].map(([league, l]) => item(state.league === league, html`data-action="filter" data-sport="${sport}" data-league="${league}"`, league, l.length))}
    </div>`)}`);
}

function draw() {
  mount(view, current.route.render(current.data, current.param));
  current.route.after?.();
}

async function navigate({ quiet = false } = {}) {
  const ticket = ++navigation;
  const url = new URL(location.href);
  const path = routeOf(url.pathname);
  const ref = url.searchParams.get('ref');
  if (ref) rememberInvite(ref);
  if (ref && path === '/') { // invite link of a static host; the server's /r/CODE counts its own visits
    api('invite', { code: ref }).catch(() => {});
    return go('/register', true);
  }
  const { route, match } = ROUTES.map(([pattern, r]) => ({ route: r, match: pattern.exec(path) })).find((r) => r.match)
    ?? { route: { title: 'غير موجودة', render: () => html`<h1>الصفحة غير موجودة</h1><p><a href="/">العودة إلى الرئيسية</a></p>` } };

  if (route.auth && !state.user) { afterLogin = path; return go('/login', true); }
  if (route.guest && state.user) return go('/', true);
  document.title = `${route.title} | هدف بت`;
  if (!quiet) {
    closeSlip();
    renderChrome();
    renderSlip();
    scrollTo(0, 0);
  }
  try {
    if (route.load && !quiet) {
      current = { route: {} };
      mount(view, html`<p class="empty">جارٍ التحميل…</p>`);
    }
    const data = await route.load?.(match[1]);
    if (ticket !== navigation) return;
    current = { route, data, param: match?.[1] };
  } catch (error) {
    if (ticket !== navigation) return;
    if (error.status === 401) { state.user = null; afterLogin = path; return go('/login', true); }
    current = { route: { render: () => html`<h1>${error.message}</h1><p><button class="btn" data-action="reload">إعادة المحاولة</button></p>` } };
  }
  draw();
}

function go(path, replace = false) {
  history[replace ? 'replaceState' : 'pushState'](null, '', pathOf(path));
  return navigate();
}

function setBalance(balance) {
  if (!state.user) return;
  state.user.balance = balance;
  $('#balance').textContent = points(balance);
}

/* ---------- live updates ---------- */
let stream;
let pressed = false;
let pendingRebuild = false;
// Redrawing between press and release would swallow the click, so wait.
addEventListener('pointerdown', () => { pressed = true; });
for (const type of ['pointerup', 'pointercancel']) {
  addEventListener(type, () => setTimeout(() => { pressed = false; if (pendingRebuild) rebuild(); }));
}

function rebuild() {
  pendingRebuild = pressed;
  if (pressed) return;
  renderSidebar();
  if (!current.route.live) return;
  const focused = document.activeElement?.closest?.('#view .odd')?.dataset;
  draw();
  if (focused) $(`.odd[data-match="${focused.match}"][data-market="${focused.market}"][data-sel="${focused.sel}"]`)?.focus({ preventScroll: true });
}

let connection = 0;
async function connect(resumed = false) {
  const ticket = ++connection;
  stream?.close();
  stream = null;
  const retry = () => setTimeout(() => { if (ticket === connection) connect(true); }, 3000);
  let next;
  try {
    next = await openStream(Boolean(state.user));
  } catch (error) {
    if (error.status === 401) state.user = null;
    return retry();
  }
  if (ticket !== connection) return next.close();
  stream = next;
  let opened = resumed;
  // Tickets work once, so the browser's own reconnect would come back anonymous.
  if (REMOTE) stream.addEventListener('error', () => { next.close(); retry(); });
  stream.addEventListener('open', () => {
    if (opened) loadState().then(() => { rebuild(); refreshSlip(); }, () => {}); // reconnected: catch up
    opened = true;
  });
  stream.addEventListener('matches', (event) => {
    const changed = JSON.parse(event.data);
    const needsRebuild = applyMatches(changed);
    const chart = extendChart(changed);
    refreshSlip();
    if (needsRebuild) rebuild();
    if (chart && $('#chart')) mount($('#chart'), chart);
  });
  stream.addEventListener('settled', async (event) => {
    const { status, payout, betId } = JSON.parse(event.data);
    toast({ won: `ربح توقعك رقم ${betId}: ${points(payout)} نقطة`, lost: `خسر توقعك رقم ${betId}`, void: `أُلغي توقعك رقم ${betId} وعادت نقاطك` }[status], status === 'won' ? 'good' : '');
    const data = await api('me').catch(() => null);
    if (data) setBalance(data.user.balance);
    if (current.route.settles) navigate({ quiet: true });
  });
}

async function loadState() {
  const data = await api('state');
  Object.assign(state, { user: data.user, provider: data.provider, rules: data.rules });
  state.matches = new Map(data.matches.map((m) => [m.id, m]));
}

async function signedIn(user) {
  state.user = user;
  connect(); // the stream must carry the new session to receive settlements
  const target = afterLogin ?? '/';
  afterLogin = null;
  await go(target, true);
}

/* ---------- events ---------- */
const actions = {
  ...slipActions,
  pick: (el) => toggle(el.dataset.match, el.dataset.market, el.dataset.sel),
  filter: (el) => {
    state.sport = el.dataset.sport;
    state.league = el.dataset.league ?? null;
    renderSidebar();
    if (!current.route.live || current.param) return go('/upcoming');
    draw();
  },
  'filter-clear': () => { state.sport = state.league = null; renderSidebar(); if (current.route.live) draw(); },
  reload: () => navigate(),
  logout: async () => { await api('logout', {}); state.user = null; connect(); go('/'); },
  refill: async () => { setBalance((await api('wallet/refill', {})).balance); navigate({ quiet: true }); },
  claim: async () => {
    const { amount, balance } = await api('referrals/claim', {});
    setBalance(balance);
    toast(`حُوّلت ${points(amount)} نقطة إلى محفظتك`, 'good');
    navigate({ quiet: true });
  },
  copy: async (el) => {
    try {
      await navigator.clipboard.writeText(el.dataset.copy);
      toast('تم النسخ', 'good');
    } catch {
      $('#ref-link').select();
      toast('المتصفح منع النسخ. الرابط محدد، انسخه يدويًا');
    }
  },
};

const submits = {
  login: async (form) => signedIn((await api('login', Object.fromEntries(new FormData(form)))).user),
  register: async (form) => {
    const body = Object.fromEntries(new FormData(form));
    await signedIn((await api('register', { ...body, adult: form.adult.checked })).user);
    toast('أُنشئ حسابك. رصيدك جاهز', 'good');
  },
  code: async (form) => {
    await api('referrals/code', { code: form.code.value });
    toast('حُفظ رمزك الجديد', 'good');
    navigate({ quiet: true });
  },
  game: (form) => playGame(form, setBalance),
};

document.addEventListener('click', async (event) => {
  const el = event.target.closest('[data-action]');
  if (el) {
    if (el.disabled) return;
    try { await actions[el.dataset.action]?.(el); } catch (error) { toast(error.message, 'bad'); }
    return;
  }
  const a = event.target.closest('a[href^="/"]');
  if (a && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
    event.preventDefault();
    go(routeOf(a.pathname));
  } else if (event.target === document.body) closeSlip();
});
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') closeSlip(); });
view.addEventListener('input', updateGameForm);
view.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  const button = $('button:not([type])', form);
  if (!button || button.disabled) return;
  button.disabled = true;
  showFormError(form, null);
  try {
    await submits[form.dataset.form](form);
  } catch (error) {
    if ($('.form-error', form)) showFormError(form, error);
    else toast(error.message, 'bad');
  } finally {
    button.disabled = false;
  }
});
addEventListener('popstate', () => navigate());

/* ---------- start ---------- */
/** A free server sleeps when idle and needs about a minute to wake up. */
async function firstLoad() {
  const note = setTimeout(() => mount(view, html`<p class="empty">الخادم يستيقظ. قد يستغرق ذلك دقيقة…</p>`), 4000);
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

try {
  await firstLoad();
  initSlip({
    onPlaced: (user) => { setBalance(user.balance); if (current.route.settles) navigate({ quiet: true }); },
    onLoginNeeded: () => { afterLogin = routeOf(location.pathname); go('/login'); },
  });
  renderSidebar();
  await navigate();
  connect();
} catch (error) {
  actions.restart = () => location.reload();
  mount(view, html`<h1>${error.message}</h1><p><button class="btn" data-action="restart">إعادة المحاولة</button></p>`);
}
