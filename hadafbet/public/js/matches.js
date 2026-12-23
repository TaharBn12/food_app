import { $$, DEMO, api, dayKey, dayName, groupBy, html, price, shortDate, time } from './util.js';
import { MARKETS, SPORTS, byStatus, marketName, selectionName, state } from './state.js';
import { isPicked } from './slip.js';
import { gamesStrip } from './games.js';

const minuteText = (m) => (m.minute === null ? 'مباشر' : m.sport === 'football' && m.minute > 90 ? `90+${m.minute - 90}'` : `${m.minute}'`);

function oddButton(m, market, selection, label) {
  const value = m.markets[market]?.[selection];
  const picked = isPicked(m.id, market, selection);
  return html`<button class="odd ${picked ? 'picked' : ''}" data-action="pick" data-match="${m.id}" data-market="${market}" data-sel="${selection}"
    aria-pressed="${picked}" title="${selectionName(market, selection, m.markets[market]?.line, m)}" ${!(m.open && value) && html`disabled`}>
    <span class="odd-label">${label}</span><span class="odd-value">${price(value)}</span></button>`;
}

function row(m) {
  const sides = [['home', m.home, m.homeScore, m.awayScore], ['away', m.away, m.awayScore, m.homeScore]];
  const twoWay = m.markets.h2h && !('draw' in m.markets.h2h);
  return html`<article class="match ${m.status}" data-row="${m.id}">
    <div class="when">${m.status === 'live'
      ? html`<bdi class="live-min" data-f="minute">${minuteText(m)}</bdi><span class="muted" data-f="detail">${m.detail}</span>`
      : m.status === 'finished' ? html`<span>انتهت</span><span class="muted">${time(m.startsAt)}</span>` : time(m.startsAt)}</div>
    <a class="teams" href="/match/${m.id}">
      ${sides.map(([side, name, score, other]) => html`<span class="team ${m.status === 'finished' && score > other ? 'winner' : ''}">
        <span class="name">${name}</span>${m.status !== 'upcoming' && html`<b data-f="${side}">${score ?? '-'}</b>`}</span>`)}
    </a>
    ${m.status !== 'finished' && html`<div class="odds">
      ${oddButton(m, 'h2h', 'home', '1')}
      ${twoWay ? html`<span></span>` : oddButton(m, 'h2h', 'draw', 'X')}
      ${oddButton(m, 'h2h', 'away', '2')}</div>`}
  </article>`;
}

const byLeague = (matches) => [...groupBy(matches, (m) => m.league)].map(([league, list]) => html`<section class="league">
  <h3>${league}</h3>${list.map(row)}</section>`);
const byDay = (matches) => [...groupBy(matches, (m) => dayKey(m.startsAt)).values()].map((list) => html`
  <h2 class="day">${dayName(list[0].startsAt)}</h2>${byLeague(list)}`);

const filterNote = () => (state.league || state.sport) && html`<p class="filter-note">عرض: ${state.league ?? SPORTS[state.sport]}
  <button class="link" data-action="filter-clear">عرض كل البطولات</button></p>`;
const none = (text) => html`<p class="empty">${text}</p>`;

export function homeView() {
  const live = byStatus('live');
  const upcoming = byStatus('upcoming');
  const isToday = (m) => dayKey(m.startsAt) === dayKey(Date.now());
  const today = upcoming.filter(isToday);
  const later = upcoming.filter((m) => !isToday(m)).slice(0, 12);
  return html`
    <h1 class="sr-only">مباريات اليوم والمباريات المباشرة</h1>
    ${!state.user && !DEMO && html`<section class="welcome"><div><h2>توقّع مباريات اليوم مجانًا</h2>
      <p>أنشئ حسابًا وابدأ بـ 10,000 نقطة افتراضية.</p></div><a class="btn accent" href="/register">إنشاء حساب</a></section>`}
    ${gamesStrip()}
    <div class="section-head"><h2><i class="dot"></i>مباشر الآن</h2><a href="/live">كل المباشر</a></div>
    ${filterNote()}
    ${live.length ? byLeague(live) : none('لا توجد مباريات جارية الآن.')}
    <div class="section-head"><h2>مباريات اليوم التي لم تبدأ</h2><a href="/upcoming">كل القادمة</a></div>
    ${today.length ? byLeague(today) : later.length ? html`${none('لا مباريات أخرى اليوم. هذه أقرب المباريات القادمة:')}${byDay(later)}` : none('لا توجد مباريات قادمة حاليًا.')}`;
}
export function liveView() {
  const list = byStatus('live');
  return html`<h1>المباريات المباشرة</h1>${filterNote()}${list.length ? byLeague(list) : none('لا توجد مباريات جارية الآن.')}`;
}
export function upcomingView() {
  const list = byStatus('upcoming');
  return html`<h1>مباريات لم تبدأ بعد</h1>${filterNote()}${list.length ? byDay(list) : none('لا توجد مباريات قادمة حاليًا.')}`;
}
export function resultsView() {
  const list = byStatus('finished').reverse();
  return html`<h1>النتائج</h1>${filterNote()}${list.length ? byDay(list) : none('لا توجد نتائج بعد.')}`;
}

/* ---------- match page ---------- */
let detail = null; // { id, history }

export async function loadMatch(id) {
  const data = await api(`matches/${encodeURIComponent(id)}`);
  state.matches.set(id, data.match);
  detail = { id, history: data.history };
}

const SIDES = ['home', 'draw', 'away'];

function chart(match) {
  const rows = detail.history.filter((h) => SIDES.some((k) => h[k]));
  if (rows.length < 2) return none(match.status === 'finished' ? 'لا يوجد سجل أسعار لهذه المباراة.' : 'سيظهر الرسم بعد أول تغيّر في السعر.');
  const W = 640, H = 200, left = 44, bottom = 24, top = 10;
  const t0 = rows[0].at, t1 = rows.at(-1).at;
  const values = rows.flatMap((h) => SIDES.map((k) => h[k])).filter(Boolean);
  // Log scale: long prices would otherwise flatten the short ones.
  const lo = Math.log(Math.max(1, Math.min(...values) * 0.95)), hi = Math.log(Math.max(...values) * 1.05);
  const x = (t) => (left + ((t - t0) / (t1 - t0 || 1)) * (W - left - 8)).toFixed(1);
  const y = (v) => (top + (1 - (Math.log(v) - lo) / (hi - lo || 1)) * (H - top - bottom)).toFixed(1);
  const path = (key) => {
    let d = '', open = false;
    for (const h of rows) {
      if (open) d += `H${x(h.at)}`;
      if (h[key]) d += open ? `V${y(h[key])}` : `M${x(h.at)} ${y(h[key])}`;
      open = Boolean(h[key]);
    }
    return d;
  };
  const names = { home: match.home, draw: 'تعادل', away: match.away };
  const used = SIDES.filter((k) => rows.some((h) => h[k]));
  return html`<ul class="legend">${used.map((k) => html`<li class="l-${k}">${names[k]} <b>${price(rows.at(-1)[k])}</b></li>`)}</ul>
    <svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="تغير أسعار نتيجة المباراة مع الوقت">
      ${[0, 0.5, 1].map((f) => Math.exp(lo + (hi - lo) * f)).map((v) => html`<line x1="${left}" x2="${W}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="0" y="${Number(y(v)) + 4}">${v.toFixed(2)}</text>`)}
      ${used.map((k) => html`<path class="l-${k}" d="${path(k)}"/>`)}
      <text x="${left}" y="${H - 4}">${time(t0)}</text><text x="${W}" y="${H - 4}" text-anchor="end">${time(t1)}</text></svg>`;
}

export function matchView() {
  const m = state.matches.get(detail.id);
  return html`<a class="back" href="/${{ live: 'live', upcoming: 'upcoming' }[m.status] ?? 'results'}">→ رجوع</a>
    <section class="scoreboard" data-row="${m.id}">
      <p>${m.league}</p>
      <h1><span>${m.home}</span>
        <span class="score">${m.status === 'upcoming' ? time(m.startsAt) : html`<b data-f="home">${m.homeScore ?? '-'}</b><i>:</i><b data-f="away">${m.awayScore ?? '-'}</b>`}</span>
        <span>${m.away}</span></h1>
      <p>${m.status === 'live' ? html`<bdi class="live-min" data-f="minute">${minuteText(m)}</bdi> <span data-f="detail">${m.detail}</span>`
        : m.status === 'upcoming' ? dayName(m.startsAt)
        : m.status === 'finished' ? html`انتهت · <bdi>${shortDate(m.startsAt)}</bdi>` : 'أُلغيت المباراة وأُعيدت النقاط'}</p>
    </section>
    ${Object.entries(MARKETS).filter(([key]) => m.markets[key]).map(([key, { options }]) => html`<section class="panel"><h2>${marketName(key, m.sport)}</h2>
      <div class="market">${options.filter((s) => s in m.markets[key]).map((s) => oddButton(m, key, s, selectionName(key, s, m.markets[key].line, m)))}</div></section>`)}
    <section class="panel"><h2>تغيّر الأسعار</h2><div id="chart">${chart(m)}</div></section>`;
}

/* ---------- live patches ---------- */
const structure = (m) => `${m.status}|${m.startsAt}|${Object.entries(m.markets).map(([k, g]) => `${k}:${g.line ?? ''}:${Object.keys(g)}`)}`;

/**
 * Applies a batch from the live stream. Values are patched in place;
 * returns true when rows must appear, move or disappear.
 */
export function applyMatches(changed) {
  let rebuild = false;
  for (const m of changed) {
    const before = state.matches.get(m.id);
    state.matches.set(m.id, m);
    if (!before || structure(before) !== structure(m)) { rebuild = true; continue; }

    const fields = { minute: minuteText(m), detail: m.detail ?? '', home: `${m.homeScore ?? '-'}`, away: `${m.awayScore ?? '-'}` };
    for (const el of $$(`[data-row="${m.id}"] [data-f]`)) {
      const field = el.dataset.f;
      if (el.textContent === fields[field]) continue;
      el.textContent = fields[field];
      if ((field === 'home' || field === 'away') && m.sport !== 'basketball') flash(el, 'goal');
    }
    for (const el of $$(`.odd[data-match="${m.id}"]`)) {
      const { market, sel } = el.dataset;
      const next = m.markets[market]?.[sel];
      const prev = before.markets[market]?.[sel];
      el.disabled = !m.open || !next;
      if (next === prev) continue;
      el.querySelector('.odd-value').textContent = price(next);
      if (next && prev) flash(el, next > prev ? 'up' : 'down');
    }
  }
  return rebuild;
}

function flash(el, name) {
  el.classList.remove('up', 'down', 'goal');
  el.classList.add(name);
  clearTimeout(el.flashTimer);
  el.flashTimer = setTimeout(() => el.classList.remove(name), 2500);
}

/** Returns a redrawn chart when the open match has a new price, else null. */
export function extendChart(changed) {
  const m = detail && changed.find((c) => c.id === detail.id);
  if (!m?.markets.h2h) return null;
  const now = { at: Date.now() };
  for (const k of SIDES) now[k] = m.markets.h2h[k] ?? null;
  const last = detail.history.at(-1);
  if (last && SIDES.every((k) => last[k] === now[k])) return null;
  detail.history.push(now);
  return chart(m);
}
