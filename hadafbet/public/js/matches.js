import { $$, dayKey, dayName, groupBy, html, price, time } from './util.js';
import { leagueName, leagueRank, selectionName, signed, state } from './state.js';
import { isPicked } from './slip.js';
import { icon } from './icons.js';
import { star } from './fav.js';

/** Club badge at a small size, or the club's first letter where there is none. */
export function badge(name, logo) {
  if (!logo) return html`<span class="crest none" aria-hidden="true">${[...name][0]}</span>`;
  const small = logo.replace('https://a.espncdn.com/i/', 'https://a.espncdn.com/combiner/i?img=/i/') + '&w=96&h=96';
  return html`<img class="crest" src="${logo.includes('/i/teamlogos/') ? small : logo}" data-full="${logo}" data-letter="${[...name][0]}" alt="" width="20" height="20" loading="lazy" decoding="async">`;
}
document.addEventListener('error', ({ target }) => {
  if (!target.matches?.('img.crest')) return;
  const { full, letter } = target.dataset;
  if (full && target.src !== full) { target.src = full; return; }
  const none = Object.assign(document.createElement('span'), { className: 'crest none', textContent: letter });
  none.setAttribute('aria-hidden', 'true');
  target.replaceWith(none);
}, true); // load errors do not bubble

export const minuteText = (m) => (m.minute === null ? 'مباشر' : m.sport === 'football' && m.minute > 90 ? `90+${m.minute - 90}'` : `${m.minute}'`);

export function oddButton(m, market, selection, label) {
  const value = m.markets[market]?.[selection];
  const picked = isPicked(m.id, market, selection);
  return html`<button class="odd ${picked && 'picked'}" data-action="pick" data-match="${m.id}" data-market="${market}" data-sel="${selection}"
    aria-pressed="${picked}" title="${selectionName(market, selection, m.markets[market]?.line, m)}" ${!(m.open && value) && html`disabled`}>
    <span class="odd-label">${label}</span><span class="odd-value">${price(value)}</span></button>`;
}

// Columns of the odds table; "more" columns are hidden on narrow screens.
const COLUMNS = [
  ['h2h', 'home', '1'], ['h2h', 'draw', 'X'], ['h2h', 'away', '2'],
  ['totals', 'over', 'أكثر'], ['totals', 'line', 'المجموع'], ['totals', 'under', 'أقل'],
  ['spread', 'home', 'هاند. 1'], ['spread', 'line', 'الفارق'], ['spread', 'away', 'هاند. 2'],
];
const cell = (m, [market, selection, label], i) => {
  const group = m.markets[market];
  const more = i > 2 ? 'more' : '';
  if (selection === 'line') return html`<span class="line ${more}">${market === 'spread' && group ? html`<bdi dir="ltr">${signed(group.line)}</bdi>` : group?.line}</span>`;
  // A market this sport does not have leaves an empty cell; a suspended one shows a dash.
  if (!group || !(selection in group)) return html`<span class="${more}"></span>`;
  return more ? html`<span class="more">${oddButton(m, market, selection, label)}</span>` : oddButton(m, market, selection, label);
};

function row(m) {
  const sides = [['home', m.home, m.homeScore, m.awayScore, m.homeLogo], ['away', m.away, m.awayScore, m.homeScore, m.awayLogo]];
  return html`<article class="match ${m.status}" data-row="${m.id}">
    <div class="when">${m.status === 'live'
      ? html`<bdi dir="ltr" class="live-min" data-f="minute">${minuteText(m)}</bdi><span data-f="detail">${m.detail}</span>`
      : m.status === 'finished' ? html`<b>انتهت</b><span>${time(m.startsAt)}</span>` : html`<b>${time(m.startsAt)}</b>`}</div>
    <a class="teams" href="match.html?id=${m.id}">
      ${sides.map(([side, name, score, other, logo]) => html`<span class="team ${m.status === 'finished' && score > other && 'winner'}">
        ${badge(name, logo)}<span class="name"><bdi>${name}</bdi></span>${m.status !== 'upcoming' && html`<b data-f="${side}">${score ?? '-'}</b>`}</span>`)}
    </a>
    ${m.status !== 'finished' && COLUMNS.map((column, i) => cell(m, column, i))}
  </article>`;
}

export const byLeague = (matches) => [...groupBy(matches, (m) => m.league)].sort((a, b) => leagueRank(a[0]) - leagueRank(b[0])).map(([league, list]) => html`<section class="league">
  <header class="match-head ${list[0].status === 'finished' && 'finished'}"><h3>${star('league', league, leagueName(league))}<a href="sport.html?sport=${list[0].sport}&league=${encodeURIComponent(league)}"><bdi>${leagueName(league)}</bdi></a></h3>
    ${list[0].status !== 'finished' && COLUMNS.map(([, , label], i) => html`<span class="${i > 2 && 'more'}">${label}</span>`)}</header>
  ${list.map(row)}</section>`);
export const byDay = (matches) => [...groupBy(matches, (m) => dayKey(m.startsAt)).values()].map((list) => html`
  <h2 class="day">${dayName(list[0].startsAt)}</h2>${byLeague(list)}`);

/* ---------- cards ---------- */
/** The most followed matches first: by competition, then by time. */
export const mostFollowed = (matches, count = 10) => matches.filter((m) => m.markets.h2h)
  .sort((a, b) => leagueRank(a.league) - leagueRank(b.league) || a.startsAt - b.startsAt).slice(0, count);

export function card(m) {
  const side = (name, logo) => html`<span class="card-team">${badge(name, logo)}<bdi>${name}</bdi></span>`;
  const h2h = m.markets.h2h;
  return html`<article class="card" data-row="${m.id}">
    <header>${icon(m.sport)}<a href="sport.html?sport=${m.sport}&league=${encodeURIComponent(m.league)}"><bdi>${leagueName(m.league)}</bdi></a>${star('match', m.id, `${m.home} - ${m.away}`)}</header>
    <a class="card-main" href="match.html?id=${m.id}">${side(m.home, m.homeLogo)}
      ${m.status === 'upcoming' ? html`<b class="card-mid">VS</b>` : html`<b class="card-mid"><span data-f="home">${m.homeScore ?? '-'}</span> : <span data-f="away">${m.awayScore ?? '-'}</span></b>`}
      ${side(m.away, m.awayLogo)}
      <span class="card-when">${m.status === 'live' ? html`<bdi dir="ltr" class="live-min" data-f="minute">${minuteText(m)}</bdi> <span data-f="detail">${m.detail}</span>`
        : m.status === 'finished' ? 'انتهت' : html`${dayName(m.startsAt)} · <bdi>${time(m.startsAt)}</bdi>`}</span></a>
    ${h2h && html`<div class="card-odds"><span>النتيجة 1X2</span>${COLUMNS.slice(0, 3).filter(([, s]) => s in h2h).map(([market, s, label]) => oddButton(m, market, s, label))}</div>`}</article>`;
}
export const cards = (name, list) => html`<div class="swipe cards" data-swipe="${name}" role="group" tabindex="0" aria-label="${name}">${list.map(card)}</div>`;

export const sectionHead = (title, tag, href, kind = '') => html`<div class="section-head"><h2>${title}</h2>${tag && html`<span class="tag ${kind}">${tag}</span>`}${href && html`<a class="pill" href="${href}">الكل</a>`}</div>`;
/** Rows of competitions: [name, matches]. */
export const leagueRows = (groups, query = '') => html`<ul class="league-rows">${groups.map(([league, list]) => html`<li>
  <a href="sport.html?sport=${list[0].sport}&league=${encodeURIComponent(league)}${query}"><span class="disc">${icon(list[0].sport)}</span><bdi>${leagueName(league)}</bdi><b class="num">${list.length}</b></a>${star('league', league, leagueName(league))}</li>`)}</ul>`;
export const listOr = (list, show, text) => (list.length ? show(list) : html`<p class="empty box">${text}</p>`);

/* ---------- accumulator of the day ---------- */
/** The admin's matches, or else the most followed ones; each with its likelier winner. */
export function dailyPicks() {
  const open = [...state.matches.values()].filter((m) => m.status === 'upcoming' && m.open && m.markets.h2h);
  const chosen = open.filter((m) => state.site.daily.includes(m.id));
  return (chosen.length ? chosen : mostFollowed(open, 3))
    .map((match) => ({ match, selection: match.markets.h2h.home <= match.markets.h2h.away ? 'home' : 'away' }));
}

/* ---------- odds chart ---------- */
export const SIDES = ['home', 'draw', 'away'];

/** Step chart of the match-result prices. history: [{ at, home, draw, away }] */
export function chart(match, history) {
  const rows = history.filter((h) => SIDES.some((k) => h[k]));
  if (rows.length < 2) return html`<p class="empty">${match.status === 'finished' ? 'لا يوجد سجل أسعار لهذه المباراة.' : 'سيظهر الرسم بعد أول تغيّر في السعر.'}</p>`;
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
      ${[0, 0.5, 1].map((f) => Math.exp(lo + (hi - lo) * f)).map((v) => html`<line x1="${left}" x2="${W}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="0" y="${Number(y(v)) + 4}">${price(v)}</text>`)}
      ${used.map((k) => html`<path class="l-${k}" d="${path(k)}"/>`)}
      <text x="${left}" y="${H - 4}">${time(t0)}</text><text x="${W}" y="${H - 4}" text-anchor="end">${time(t1)}</text></svg>`;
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
      if ((field === 'home' || field === 'away') && m.sport === 'football') flash(el, 'goal');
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
