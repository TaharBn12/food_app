/**
 * Every competition of a sport and then one competition's matches. Football competitions,
 * being many, are grouped by country first.
 */
import { $, api, groupBy, html } from '../util.js';
import { countryName, countryOf, byRankInCountry, countryOrder } from '../countries.js';
import { SPORTS, leagueName, state } from '../state.js';
import { CATALOG_SPORTS } from '../shared/catalog.js';
import { byDay, listOr } from '../matches.js';
import { icon } from '../icons.js';
import { draw, params, start } from '../shell.js';

const sport = Object.hasOwn(CATALOG_SPORTS, params.get('sport') ?? '') ? params.get('sport') : 'football';
const football = sport === 'football';
const slug = params.get('league');
const country = !football ? null : slug ? countryOf(slug) : params.get('country');
let ids = [];
let title = country ? countryName(country) : `بطولات ${SPORTS[sport]}`;

const crest = (logo) => (logo ? html`<img class="crest" src="${logo}" alt="" width="28" height="28" loading="lazy">` : icon(sport));
const leagueLink = (l) => row(`leagues.html?sport=${sport}&league=${encodeURIComponent(l.slug)}`, crest(l.logo), leagueName(l.name));
const leagueList = (all) => html`<ul class="sport-rows">${all.map(leagueLink)}</ul>`;
const row = (href, sign, name, count) => html`<li><a href="${href}">${sign}<span><bdi>${name}</bdi></span>${count && html`<b class="num">${count}</b>`}</a></li>`;

$('#search').hidden = Boolean(slug);
$('#search').addEventListener('input', draw);

start({
  live: true,
  parent: 'upcoming',
  async load() {
    if (slug) {
      const data = await api(`leagues/${sport}/${encodeURIComponent(slug)}`);
      for (const m of data.matches) state.matches.set(m.id, m);
      ids = data.matches.map((m) => m.id);
      title = leagueName(data.league.name);
      return data;
    }
    return api(`leagues/${sport}`);
  },
  render(data) {
    $('h1').textContent = title;
    document.title = `${title} | هدف بت`;
    const back = html`${!slug && !country && html`<nav class="within swipe" data-swipe="sports" aria-label="الرياضة">${Object.keys(CATALOG_SPORTS).map((key) => html`<a href="leagues.html?sport=${key}" ${key === sport && html`aria-current="page"`}>${SPORTS[key]}</a>`)}</nav>`}
      ${(slug || country) && html`<p class="back-link"><a href="leagues.html?sport=${sport}">${football ? 'كل الدول' : `كل بطولات ${SPORTS[sport]}`}</a>${slug && country && html` · <a href="leagues.html?country=${country}">${countryName(country)}</a>`}</p>`}`;
    if (slug) {
      const list = ids.map((id) => state.matches.get(id)).filter((m) => m && (m.status === 'live' || m.status === 'upcoming'));
      return html`${back}${listOr(list, byDay, 'لا توجد مباريات قادمة لهذه البطولة لدى ESPN حاليًا.')}`;
    }
    const words = $('#search').value.trim().toLowerCase();
    const found = data.leagues.filter((l) => !words || `${l.name} ${leagueName(l.name)} ${football ? countryName(countryOf(l.slug)) : ''}`.toLowerCase().includes(words));
    if (!football || country || words) {
      const list = country && !words ? found.filter((l) => countryOf(l.slug) === country) : found;
      return html`${back}${listOr(football ? [...list].sort(byRankInCountry) : list, leagueList, 'لا توجد بطولة بهذا الاسم.')}`;
    }
    const countries = [...groupBy(found, (l) => countryOf(l.slug))].sort((a, b) => countryOrder(a[0], b[0]));
    return html`${back}<ul class="sport-rows">${countries.map(([code, list]) => row(`leagues.html?country=${code}`, icon('football'), countryName(code), list.length))}</ul>`;
  },
});
