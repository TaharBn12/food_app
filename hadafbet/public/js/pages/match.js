import { $, $$, api, dayName, html, mount, shortDate, store, time } from '../util.js';
import { MARKETS, leagueName, marketName, selectionName, signed, state } from '../state.js';
import { SIDES, badge, chart, minuteText, oddButton } from '../matches.js';
import { icon } from '../icons.js';
import { star } from '../fav.js';
import { draw, params, start } from '../shell.js';

const id = params.get('id') ?? '';
const SHORT = { home: '1', draw: 'X', away: '2' };
const FILTERS = { all: 'كل الأسواق', h2h: 'النتيجة', double_chance: 'فرصة مزدوجة', draw_no_bet: 'تعادل لا يُحسب', btts: 'كلا الفريقين يسجل', totals: 'المجموع', spread: 'هانديكاب', team_totals: 'مجموع فريق', odd_even: 'زوجي/فردي', multigoals: 'نطاق أهداف', correct_score: 'النتيجة الصحيحة', clean_sheet: 'شباك نظيفة', win_to_nil: 'فوز دون استقبال', result_btts: 'النتيجة + كلاهما', winning_margin: 'فارق الأهداف', exact_goals: 'مجموع exact', home_exact_goals: 'أهداف المضيف exact', away_exact_goals: 'أهداف الضيف exact', chart: 'تغيّر الأسعار' };
const STATS = {
  possessionPct: 'الاستحواذ %', totalShots: 'التسديدات', shotsOnTarget: 'على المرمى', wonCorners: 'الركنيات', foulsCommitted: 'الأخطاء', yellowCards: 'بطاقات صفراء', redCards: 'بطاقات حمراء',
  fieldGoalPct: 'دقة التصويب %', threePointFieldGoalPct: 'دقة الثلاثيات %', totalRebounds: 'المتابعات', assists: 'التمريرات الحاسمة', steals: 'السرقات', turnovers: 'فقدان الكرة',
};
const yearFormat = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' });

let history = [];
let details = null; // null = still loading
let filter = 'all';
const closed = new Set();
const savedPins = store.read('hb_pins', []);
const pins = new Set(Array.isArray(savedPins) ? savedPins : []);

/* ---------- header ---------- */
const score = (m) => (m.status === 'upcoming' ? 'VS'
  : html`<span data-f="home">${m.homeScore ?? '-'}</span> : <span data-f="away">${m.awayScore ?? '-'}</span>`);
function status(m) {
  if (m.status === 'live') return html`<bdi dir="ltr" class="live-min" data-f="minute">${minuteText(m)}</bdi> <span data-f="detail">${m.detail}</span>`;
  if (m.status === 'finished') return html`انتهت · <bdi>${shortDate(m.startsAt)}</bdi>`;
  if (m.status === 'cancelled') return 'أُلغيت المباراة وأُعيد المبلغ';
  return html`${dayName(m.startsAt)} · <bdi>${time(m.startsAt)}</bdi>`;
}
const game = (g) => html`<li><span>${badge(g.home, g.homeLogo)}<bdi>${g.home}</bdi></span>
  <span class="when"><b>${g.homeScore} : ${g.awayScore}</b><bdi>${yearFormat.format(g.at)}</bdi></span><span><bdi>${g.away}</bdi>${badge(g.away, g.awayLogo)}</span></li>`;
/** Titled lists of past games: meetings first, then each team's form. */
const pastGames = () => [['المواجهات السابقة', details?.meetings ?? []], ...(details?.recent ?? []).map((r) => [`آخر مباريات ${r.team}`, r.games])].filter(([, games]) => games.length);

function slides(m) {
  const list = [html`<div class="slide main">
      <div class="versus"><span>${badge(m.home, m.homeLogo)}<bdi>${m.home}</bdi></span><b class="score">${score(m)}</b><span>${badge(m.away, m.awayLogo)}<bdi>${m.away}</bdi></span></div>
      ${m.status === 'upcoming' && html`<p class="countdown" data-countdown></p>`}<p>${status(m)}</p></div>`];
  if (details?.stats.length) {
    list.push(html`<div class="slide"><h2>إحصاءات المباراة</h2><ul class="stat-rows">${details.stats.map((s) => html`<li><b>${s.home}</b><span>${STATS[s.name]}</span><b>${s.away}</b>
      <i style="--share:${Math.round((s.home / (s.home + s.away || 1)) * 100)}%"></i></li>`)}</ul></div>`);
  }
  const past = pastGames();
  if (past.length) {
    list.push(html`<div class="slide"><h2>${past[0][0]}</h2><ul class="past">${past[0][1].slice(0, 3).map(game)}</ul>
      <button class="expand" data-action="expand">${icon('down')}كل المباريات السابقة</button></div>`);
  }
  if (details?.venue) {
    const { name, city, country, image } = details.venue;
    list.push(html`<div class="slide venue">${image ? html`<img src="${image}" alt="" loading="lazy">` : html`<span class="disc">${icon('stadium')}</span>`}
      <dl><dt>الملعب</dt><dd><bdi>${name}</bdi></dd>${city && html`<dt>المدينة</dt><dd><bdi>${city}</bdi></dd>`}${country && html`<dt>البلد</dt><dd><bdi>${country}</bdi></dd>`}</dl></div>`);
  }
  return list;
}

/* ---------- markets ---------- */
function label(m, key, side, line) {
  if (key === 'h2h') return SHORT[side];
  if (key === 'double_chance') return side;
  if (key === 'draw_no_bet') return html`<bdi>${m[side]}</bdi>`;
  if (key === 'btts') return side === 'yes' ? 'نعم' : 'لا';
  if (key === 'spread') return html`<bdi>${m[side]}</bdi> <bdi dir="ltr">(${signed(side === 'home' ? line : -line)})</bdi>`;
  return selectionName(key, side, line, m);
}
function market(m, key) {
  const group = m.markets[key];
  const baseOptions = MARKETS[key].options.length ? MARKETS[key].options : Object.keys(group ?? {});
  const options = baseOptions.filter((s) => s in (group ?? {}));
  const open = !closed.has(key);
  return html`<section class="market-card" data-market-card="${key}">
    <h2><button class="market-title" data-action="fold" data-key="${key}" aria-expanded="${open}"><span>${marketName(key, m.sport)}</span><small>(${options.length})</small></button></h2>
    <button class="round" data-action="pin" data-key="${key}" aria-pressed="${pins.has(key)}" aria-label="تثبيت ${marketName(key, m.sport)} في الأعلى">${icon('pin')}</button>
    <button class="round fold" data-action="fold" data-key="${key}" tabindex="-1" aria-hidden="true">${icon('down')}</button>
    ${open && html`<div class="market n${options.length}">${options.map((s) => oddButton(m, key, s, label(m, key, s, group.line)))}</div>`}</section>`;
}

function view() {
  const m = state.matches.get(id);
  const keys = Object.keys(MARKETS).filter((key) => m.markets[key]).sort((a, b) => pins.has(b) - pins.has(a));
  const filters = ['all', ...Object.keys(MARKETS).filter((key) => m.markets[key]), 'chart'];
  if (!filters.includes(filter)) filter = 'all';
  const list = slides(m);
  return html`<div class="mini" data-row="${m.id}" aria-hidden="true"><div><span>${badge(m.home, m.homeLogo)}<bdi>${m.home}</bdi></span><b>${score(m)}</b><span><bdi>${m.away}</bdi>${badge(m.away, m.awayLogo)}</span></div></div>
    <section class="hero" data-row="${m.id}">
      <h1 class="sr-only">${m.home} - ${m.away}</h1>
      <div class="hero-bar"><button class="round" data-action="back" aria-label="رجوع">${icon('back')}</button><bdi>${leagueName(m.league)}</bdi>${star('match', m.id, `${m.home} - ${m.away}`)}</div>
      <div class="slides" data-swipe="hero" tabindex="0" role="group" aria-label="معلومات المباراة">${list}</div>
      <div class="dots">${list.length > 1 && list.map((_, i) => html`<button data-action="slide" data-to="${i}" aria-label="الشريحة ${i + 1} من ${list.length}"></button>`)}</div>
    </section>
    <div class="sheet"><div class="filters swipe" data-swipe="filters" role="group" aria-label="الأسواق">${filters.map((key) => html`<button data-action="filter" data-key="${key}" aria-pressed="${key === filter}">${FILTERS[key]}</button>`)}</div></div>
    ${m.computed && m.status === 'upcoming' && html`<p class="note">لا يوجد سعر منشور لهذه المباراة، فحسبه الموقع من سجل الطرفين. ليس سعر شركة مراهنات.</p>`}
    ${m.markets.double_chance && m.status === 'upcoming' && html`<p class="note">الفرصة المزدوجة وبعض الأسواق الإضافية محسوبة من أسعار نتيجة المباراة.</p>`}
    ${m.status === 'live' && html`<p class="note">بدأت المباراة، فأُغلق التوقع عليها. الأسعار المعروضة للاطلاع فقط.</p>`}
    ${!keys.length && filter === 'all' && html`<p class="empty box">${m.status === 'upcoming' ? 'لم تُعلن أسعار هذه المباراة بعد.' : 'لا توجد أسعار لهذه المباراة.'}</p>`}
    ${keys.filter((key) => filter === 'all' || filter === key).map((key) => market(m, key))}
    ${(filter === 'all' || filter === 'chart') && html`<section class="panel"><h2>تغيّر الأسعار</h2><div id="chart">${chart(m, history)}</div></section>`}`;
}

/* ---------- behaviour ---------- */
const slider = () => $('.slides');
function markDot() {
  const box = slider();
  const now = Math.round(Math.abs(box.scrollLeft) / box.clientWidth);
  $$('.dots button').forEach((dot, i) => dot.toggleAttribute('aria-current', i === now));
}
function tick() {
  const el = $('[data-countdown]');
  if (!el) return;
  const left = Math.max(0, Math.floor((state.matches.get(id).startsAt - Date.now()) / 1000));
  const days = Math.floor(left / 86_400);
  const parts = [left % 86_400 / 3600, left % 3600 / 60, left % 60].map((n) => String(Math.floor(n)).padStart(2, '0'));
  mount(el, html`<span>${days ? `تبدأ بعد ${days === 1 ? 'يوم' : days === 2 ? 'يومين' : days < 11 ? `${days} أيام` : `${days} يومًا`}` : 'تبدأ بعد'}</span><span class="digits" dir="ltr">${parts.map((p, i) => html`${i > 0 && ':'}<b>${p}</b>`)}</span>`);
}
setInterval(tick, 1000);

// Once the header has scrolled away, a slim bar keeps the teams and score in view.
const watcher = new IntersectionObserver(([entry]) => document.body.classList.toggle('scrolled', !entry.isIntersecting && entry.boundingClientRect.top < 0), { rootMargin: '-60px 0px 0px' });

async function loadDetails() {
  const answer = await api(`matches/${encodeURIComponent(id)}/details`).catch(() => null); // extra information only
  if (!answer || JSON.stringify(answer) === JSON.stringify(details)) return;
  details = answer;
  draw();
}

function showPast() {
  const dialog = document.createElement('dialog');
  dialog.className = 'past-dialog';
  dialog.setAttribute('aria-label', 'المباريات السابقة');
  mount(dialog, html`<header><h2>المباريات السابقة</h2><button class="round" aria-label="إغلاق">${icon('close')}</button></header>
    ${pastGames().map(([title, games]) => html`<h3>${title}</h3><ul class="past">${games.map(game)}</ul>`)}`);
  dialog.addEventListener('click', (event) => { if (event.target === dialog || event.target.closest('button')) dialog.close(); });
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}
/** Redraws and puts the focus back on the button that was pressed. */
function redraw(el) {
  const { action, key } = el.dataset;
  draw();
  $(`[data-action="${action}"][data-key="${key}"]`)?.focus({ preventScroll: true });
}

start({
  live: true,
  async load() {
    const data = await api(`matches/${encodeURIComponent(id)}`);
    state.matches.set(id, data.match);
    const viewed = store.read('hb_viewed', []);
    store.write('hb_viewed', [id, ...(Array.isArray(viewed) ? viewed : []).filter((v) => v !== id)].slice(0, 20));
    history = data.history;
    document.title = `${data.match.home} - ${data.match.away} | هدف بت`;
    loadDetails();
    setInterval(() => { if (state.matches.get(id).status === 'live' && !document.hidden) loadDetails(); }, 60_000);
  },
  render: view,
  after() {
    tick();
    markDot();
    slider().addEventListener('scroll', markDot, { passive: true });
    watcher.disconnect();
    watcher.observe($('.hero'));
  },
  onMatches(changed) {
    const m = changed.find((c) => c.id === id);
    if (!m?.markets.h2h) return;
    const now = { at: Date.now() };
    for (const side of SIDES) now[side] = m.markets.h2h[side] ?? null;
    const last = history.at(-1);
    if (last && SIDES.every((side) => last[side] === now[side])) return;
    history.push(now);
    if ($('#chart')) mount($('#chart'), chart(m, history));
  },
  actions: {
    back() {
      if (document.referrer.startsWith(`${location.origin}/`) && window.history.length > 1) window.history.back();
      else location.href = 'index.html';
    },
    slide(el) { const box = slider(); box.scrollTo({ left: -el.dataset.to * box.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' }); },
    expand: showPast,
    filter(el) { filter = el.dataset.key; redraw(el); },
    fold(el) { const { key } = el.dataset; if (!closed.delete(key)) closed.add(key); redraw(el); },
    pin(el) { const { key } = el.dataset; if (!pins.delete(key)) pins.add(key); store.write('hb_pins', [...pins]); redraw(el); },
  },
});
