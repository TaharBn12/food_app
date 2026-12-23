import { $, api, dayName, html, mount, shortDate, time } from '../util.js';
import { MARKETS, leagueName, marketName, selectionName, state } from '../state.js';
import { SIDES, badge, chart, minuteText, oddButton } from '../matches.js';
import { params, start } from '../shell.js';

const id = params.get('id') ?? '';
let history = [];

function score(m) {
  return m.status === 'upcoming' ? time(m.startsAt)
    : html`<b data-f="home">${m.homeScore ?? '-'}</b><i>:</i><b data-f="away">${m.awayScore ?? '-'}</b>`;
}
function status(m) {
  if (m.status === 'live') return html`<bdi dir="ltr" class="live-min" data-f="minute">${minuteText(m)}</bdi> <span data-f="detail">${m.detail}</span>`;
  if (m.status === 'upcoming') return dayName(m.startsAt);
  if (m.status === 'finished') return html`انتهت · <bdi>${shortDate(m.startsAt)}</bdi>`;
  return 'أُلغيت المباراة وأُعيدت النقاط';
}

start({
  live: true,
  async load() {
    const data = await api(`matches/${encodeURIComponent(id)}`);
    state.matches.set(id, data.match);
    history = data.history;
    document.title = `${data.match.home} - ${data.match.away} | هدف بت`;
  },
  render() {
    const m = state.matches.get(id);
    return html`<section class="scoreboard" data-row="${m.id}">
        <p><bdi>${leagueName(m.league)}</bdi></p>
        <h1><span class="side">${badge(m.home, m.homeLogo)}<bdi>${m.home}</bdi></span><span class="score">${score(m)}</span><span class="side">${badge(m.away, m.awayLogo)}<bdi>${m.away}</bdi></span></h1>
        <p>${status(m)}</p>
      </section>
      ${m.status === 'live' && html`<p class="note">بدأت المباراة، فأُغلق التوقع عليها. الأسعار المعروضة للاطلاع فقط.</p>`}
      <div class="markets">${Object.entries(MARKETS).filter(([key]) => m.markets[key]).map(([key, { options }]) => html`<section class="panel"><h2>${marketName(key, m.sport)}</h2>
        <div class="market">${options.filter((s) => s in m.markets[key]).map((s) => oddButton(m, key, s, selectionName(key, s, m.markets[key].line, m)))}</div></section>`)}</div>
      <section class="panel"><h2>تغيّر الأسعار</h2><div id="chart">${chart(m, history)}</div></section>`;
  },
  onMatches(changed) {
    const m = changed.find((c) => c.id === id);
    if (!m?.markets.h2h || !$('#chart')) return;
    const now = { at: Date.now() };
    for (const side of SIDES) now[side] = m.markets.h2h[side] ?? null;
    const last = history.at(-1);
    if (last && SIDES.every((side) => last[side] === now[side])) return;
    history.push(now);
    mount($('#chart'), chart(m, history));
  },
});
