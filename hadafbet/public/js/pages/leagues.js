/** Every football competition: countries, then a country's competitions, then one competition's matches. */
import { $, api, groupBy, html } from '../util.js';
import { countryName, countryOf, byRankInCountry, countryOrder } from '../countries.js';
import { leagueName, state } from '../state.js';
import { byDay, listOr } from '../matches.js';
import { icon } from '../icons.js';
import { draw, params, start } from '../shell.js';

const slug = params.get('league');
const country = slug ? countryOf(slug) : params.get('country');
let ids = [];
let title = country ? countryName(country) : 'بطولات كرة القدم';

const crest = (logo) => (logo ? html`<img class="crest" src="${logo}" alt="" width="28" height="28" loading="lazy">` : icon('football'));
const row = (href, sign, name, count) => html`<li><a href="${href}">${sign}<span><bdi>${name}</bdi></span>${count && html`<b class="num">${count}</b>`}</a></li>`;

$('#search').hidden = Boolean(slug);
$('#search').addEventListener('input', draw);

start({
  live: true,
  parent: 'upcoming',
  async load() {
    if (slug) {
      const data = await api(`leagues/${encodeURIComponent(slug)}`);
      for (const m of data.matches) state.matches.set(m.id, m);
      ids = data.matches.map((m) => m.id);
      title = leagueName(data.league.name);
      return data;
    }
    return api('leagues');
  },
  render(data) {
    $('h1').textContent = title;
    document.title = `${title} | هدف بت`;
    const back = country && html`<p class="back-link"><a href="leagues.html">كل الدول</a>${slug && html` · <a href="leagues.html?country=${country}">${countryName(country)}</a>`}</p>`;
    if (slug) {
      const list = ids.map((id) => state.matches.get(id)).filter((m) => m && (m.status === 'live' || m.status === 'upcoming'));
      return html`${back}${listOr(list, byDay, 'لا توجد مباريات قادمة لهذه البطولة لدى ESPN حاليًا.')}`;
    }
    const words = $('#search').value.trim().toLowerCase();
    const found = data.leagues.filter((l) => !words || `${l.name} ${leagueName(l.name)} ${countryName(countryOf(l.slug))}`.toLowerCase().includes(words));
    if (country || words) {
      const list = found.filter((l) => words || countryOf(l.slug) === country).sort(byRankInCountry);
      return html`${back}${listOr(list, (all) => html`<ul class="sport-rows">${all.map((l) => row(`leagues.html?league=${encodeURIComponent(l.slug)}`, crest(l.logo), leagueName(l.name)))}</ul>`, 'لا توجد بطولة بهذا الاسم.')}`;
    }
    const countries = [...groupBy(found, (l) => countryOf(l.slug))].sort((a, b) => countryOrder(a[0], b[0]));
    return html`<ul class="sport-rows">${countries.map(([code, list]) => row(`leagues.html?country=${code}`, icon('football'), countryName(code), list.length))}</ul>`;
  },
});
