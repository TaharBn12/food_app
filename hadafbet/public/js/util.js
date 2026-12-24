import { API } from './site-config.js';
import { formatOdds } from './prefs.js';

class Safe { constructor(value) { this.value = value; } }
const escapeText = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const part = (v) => (v === null || v === undefined || v === false ? '' : v instanceof Safe ? v.value : Array.isArray(v) ? v.map(part).join('') : escapeText(v));

/** Tagged template that escapes every interpolated value. */
export const html = (strings, ...values) => new Safe(strings.reduce((out, s, i) => out + part(values[i - 1]) + s));
export const DEMO = API === 'demo';
export const REMOTE = Boolean(API) && !DEMO;
const demo = DEMO ? await import('./demo.js') : null;

export const mount = (el, content) => { el.innerHTML = part(content); };
export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
/** Server amounts are in hundredths of a dinar. */
export const money = (amount) => number.format(amount / 100);
export const points = money; // old name, kept for pages that use numbers only
export const DZD = 'د.ج';
export const price = (value) => (value > 1 ? formatOdds(value) : '–');
export const percent = (basisPoints) => `${basisPoints / 100}%`;

const timeFormat = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });
const dateFormat = new Intl.DateTimeFormat('ar-DZ-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long' });
const shortFormat = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
export const time = (at) => timeFormat.format(at);
export const shortDate = (at) => shortFormat.format(at).replace(',', '');
export const dayKey = (at) => new Date(at).toDateString();
export function dayName(at) {
  const day = 86_400_000;
  const key = dayKey(at);
  if (key === dayKey(Date.now())) return 'اليوم';
  if (key === dayKey(Date.now() + day)) return 'غدًا';
  if (key === dayKey(Date.now() - day)) return 'أمس';
  return dateFormat.format(at);
}
export function groupBy(list, keyOf) {
  const groups = new Map();
  for (const item of list) {
    const key = keyOf(item);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return groups;
}

export async function api(path, body) {
  if (DEMO) return demo.api(path, body);
  const token = REMOTE ? store.read('hb_token', null) : null;
  const auth = token ? { Authorization: `Bearer ${token}` } : {};
  let response;
  try {
    response = await fetch(`${API}/api/${path}`, body === undefined ? { headers: auth } : {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'hadafbet', ...auth },
      body: JSON.stringify(body),
    });
  } catch {
    throw Object.assign(new Error('تعذر الاتصال بالخادم. تحقق من الإنترنت وأعد المحاولة'), { status: 0 });
  }
  const data = await response.json().catch(() => ({}));
  if (REMOTE && data.token) store.write('hb_token', data.token);
  if (REMOTE && (path === 'logout' || (response.status === 401 && path !== 'login'))) store.write('hb_token', null);
  if (!response.ok) throw Object.assign(new Error(data.error || 'حدث خطأ. أعد المحاولة'), { status: response.status, data });
  return data;
}

/** Opens the live feed. Resolves to an object with addEventListener and close. */
export async function openStream(signedIn) {
  if (DEMO) return demo.stream;
  let query = '';
  if (REMOTE && signedIn) query = `?ticket=${(await api('stream-ticket', {})).ticket}`;
  return new EventSource(`${API}/api/stream${query}`);
}

export function toast(message, kind = '') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = message;
  $('#toasts').append(el);
  setTimeout(() => el.remove(), 4500);
}

/** Opens another page of the site and shows a message there. */
export function visit(page, message) {
  if (message) try { sessionStorage.setItem('hb_flash', message); } catch { /* storage unavailable */ }
  location.href = page;
}
export function showFlash() {
  try {
    const message = sessionStorage.getItem('hb_flash');
    sessionStorage.removeItem('hb_flash');
    if (message) toast(message, 'good');
  } catch { /* storage unavailable */ }
}

export const store = {
  read(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
  write(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable */ } },
};
export const uuid = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
