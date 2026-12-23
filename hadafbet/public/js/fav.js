/** Starred matches and competitions, kept in this browser. */
import { $$, html, store } from './util.js';
import { icon } from './icons.js';

const saved = store.read('hb_fav', {});
const lists = { match: new Set(Array.isArray(saved.match) ? saved.match : []), league: new Set(Array.isArray(saved.league) ? saved.league : []) };
export const isFav = (kind, id) => lists[kind].has(id);

export const star = (kind, id, name) => html`<button class="round star" data-action="fav" data-kind="${kind}" data-id="${id}"
  aria-pressed="${isFav(kind, id)}" aria-label="المفضلة: ${name}">${icon('star')}</button>`;

export function toggleFav({ dataset: { kind, id } }) {
  if (!lists[kind].delete(id)) lists[kind].add(id);
  store.write('hb_fav', { match: [...lists.match].slice(-200), league: [...lists.league] });
  for (const el of $$('.star')) if (el.dataset.kind === kind && el.dataset.id === id) el.setAttribute('aria-pressed', isFav(kind, id));
}
