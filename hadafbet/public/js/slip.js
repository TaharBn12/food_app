import { $, $$, DZD, api, html, money, mount, price, store, toast, uuid } from './util.js';
import { marketName, selectionName, state } from './state.js';
import { icon } from './icons.js';
import { prefs } from './prefs.js';

const saved = store.read('hb_slip', {});
const slip = {
  items: Array.isArray(saved.items) ? saved.items : [],
  mode: saved.mode === 'single' ? 'single' : 'multi',
  stake: saved.stake ?? '100',
  accept: saved.accept ?? false,
  useBonus: false,
  busy: false,
};
let requestId = uuid(); // changes with the slip, so a retried request cannot bet twice
let hooks = {};

const keyOf = (s) => `${s.matchId}|${s.market}|${s.selection}`;
export const isPicked = (matchId, market, selection) => slip.items.some((s) => keyOf(s) === `${matchId}|${market}|${selection}`);
function save() {
  store.write('hb_slip', { items: slip.items, mode: slip.mode, stake: slip.stake, accept: slip.accept });
  requestId = uuid();
}

function current(item) {
  const match = state.matches.get(item.matchId);
  const group = match?.open ? match.markets[item.market] : null;
  return group?.[item.selection] ? { odds: group[item.selection], line: group.line ?? null } : null;
}
function changed(item) {
  const now = current(item);
  return Boolean(now) && (now.odds !== item.odds || now.line !== item.line);
}

/** The bonus account pays only for 3 matches, odds 1.40+, on match result or double chance. */
function bonusEligible() {
  const rules = state.rules.bonus ?? { legs: 3, minOdds: 1.4, markets: ['h2h', 'double_chance'] };
  if (slip.mode !== 'multi' || slip.items.length !== rules.legs) return false;
  if (new Set(slip.items.map((s) => s.matchId)).size !== rules.legs) return false;
  return slip.items.every((s) => rules.markets.includes(s.market) && (current(s)?.odds ?? s.odds) >= rules.minOdds);
}

export function toggle(matchId, market, selection) {
  const match = state.matches.get(matchId);
  if (isPicked(matchId, market, selection)) {
    slip.items = slip.items.filter((s) => keyOf(s) !== `${matchId}|${market}|${selection}`);
  } else {
    const group = match?.markets[market];
    if (!match?.open || !group?.[selection]) return;
    // One selection per match keeps the slip valid as a combined bet.
    slip.items = slip.items.filter((s) => s.matchId !== matchId);
    if (slip.items.length >= 12) return toast('الحد الأقصى 12 اختيارًا في القسيمة', 'bad');
    slip.items.push({ matchId, market, selection, odds: group[selection], line: group.line ?? null, home: match.home, away: match.away, sport: match.sport });
  }
  save();
  renderSlip();
}

function totals() {
  const stake = Math.round(Number(slip.stake) * 100) || 0;
  const single = slip.mode === 'single' || slip.items.length < 2;
  const odds = Math.round(slip.items.reduce((t, s) => t * s.odds, 1) * 100) / 100;
  const cap = (n) => Math.min(state.rules.maxPayout ?? Infinity, Math.floor(n + 1e-6));
  return {
    single, odds,
    cost: single ? stake * slip.items.length : stake,
    payout: single ? slip.items.reduce((t, s) => t + cap(stake * s.odds), 0) : cap(stake * odds),
  };
}

/* ---------- share codes ---------- */
export const slipCode = (picks) => picks.map((s) => `${s.matchId ?? s.match_id}.${s.market}.${s.selection}`).join('~');
/** Adds the open picks of a code to the slip and returns how many were added. */
export function loadCode(code) {
  let added = 0;
  for (const part of String(code).trim().split('~').slice(0, 12)) {
    const [matchId, market, selection] = part.split('.');
    if (isPicked(matchId, market, selection)) continue;
    toggle(matchId, market, selection);
    if (isPicked(matchId, market, selection)) added++;
  }
  return added;
}

const option = (href, sign, label, note) => html`<li><a href="${href}"><span class="disc">${icon(sign)}</span><span><strong>${label}</strong><small>${note}</small></span></a></li>`;
const emptySlip = () => html`<p class="empty"><b>قسيمتك فارغة</b><br>اضغط على سعر أي مباراة، أو اختر:</p>
  <ul class="slip-options">
    ${option('upcoming.html#search', 'search', 'البحث عن مباراة', 'ابحث باسم الفريق أو البطولة')}
    ${!state.site.hidden.includes('daily') && option('daily.html', 'stack', 'تراكمي اليوم', 'اختيارات جاهزة')}
    ${option(state.user ? 'wallet.html' : 'register.html', 'wallet', state.user ? 'محفظتي' : 'إنشاء حساب', state.user ? `رصيدك ${money(state.user.balance)} ${DZD}` : 'سجّل وأودع للبدء')}
  </ul>
  <form class="slip-load"><label for="slip-code">تحميل قسيمة برمزها</label><div><input id="slip-code" name="code" dir="ltr" autocomplete="off" required><button class="btn">تحميل</button></div></form>`;

export function renderSlip() {
  const el = $('#slip');
  const close = html`<button class="icon-btn slip-close" data-action="slip-close" aria-label="إغلاق القسيمة">${icon('close')}</button>`;
  if (!slip.items.length) {
    mount(el, html`<div class="slip-head"><h2>قسيمة التوقع</h2>${close}</div>
      ${emptySlip()}`);
  } else {
    const several = slip.items.length > 1;
    mount(el, html`
      <div class="slip-head"><h2>قسيمة التوقع <span class="count">${slip.items.length}</span></h2>
        <button class="link" data-action="slip-clear">مسح الكل</button>${close}</div>
      ${several && html`<div class="segmented" role="group" aria-label="نوع القسيمة">
        <button data-action="slip-mode" data-mode="multi" aria-pressed="${slip.mode === 'multi'}">مجمعة</button>
        <button data-action="slip-mode" data-mode="single" aria-pressed="${slip.mode === 'single'}">فردية</button></div>`}
      <ul class="slip-items"></ul>
      <form class="slip-form">
        <label for="stake">${several && slip.mode === 'single' ? 'المبلغ لكل توقع' : 'المبلغ (د.ج)'}</label>
        <input id="stake" name="stake" type="number" inputmode="decimal" min="10" step="any" required value="${slip.stake}">
        <small class="muted">من ${money(state.rules.minStake ?? 1000)} إلى ${money(state.rules.maxStake ?? 5_000_000)} ${DZD}</small>
        <div class="chips">${prefs.stakes.map((n) => html`<button type="button" data-action="slip-stake" data-value="${n}">${n}</button>`)}</div>
        <label class="check"><input type="checkbox" name="accept" ${slip.accept && html`checked`}> قبول تغيّر الأسعار تلقائيًا</label>
        <div class="slip-summary"></div>
        <button type="button" class="link" data-action="slip-share">نسخ رمز القسيمة</button>
      </form>`);
    refreshSlip();
  }
  mount($('#tabbar .slip-count'), slip.items.length > 0 && html`<b>${slip.items.length}</b>`);
  for (const button of $$('.odd[data-match]')) {
    const picked = isPicked(button.dataset.match, button.dataset.market, button.dataset.sel);
    button.classList.toggle('picked', picked);
    button.setAttribute('aria-pressed', picked);
  }
}

/** Updates prices without touching the stake field, so typing is never interrupted. */
export function refreshSlip() {
  const list = $('#slip .slip-items');
  if (!list) return;
  if (slip.accept && !slip.busy) for (const s of slip.items) Object.assign(s, current(s) ?? {});
  mount(list, slip.items.map((s) => {
    const now = current(s);
    return html`<li class="${now ? '' : 'closed'}">
      <button class="icon-btn" data-action="slip-remove" data-key="${keyOf(s)}" aria-label="حذف ${s.home} - ${s.away}">${icon('close')}</button>
      <strong>${selectionName(s.market, s.selection, now?.line ?? s.line, s)}</strong>
      <span class="muted">${marketName(s.market, s.sport)}</span>
      <span class="muted">${s.home} - ${s.away}</span>
      <span class="slip-odd">${!now ? 'مغلق' : now.odds !== s.odds ? html`<s>${price(s.odds)}</s> ${price(now.odds)}` : price(s.odds)}</span></li>`;
  }));
  const t = totals();
  const closed = slip.items.some((s) => !current(s));
  const paused = state.site.bettingOpen === false;
  const eligible = bonusEligible();
  if (!eligible) slip.useBonus = false;
  const hasBonus = Boolean(state.user?.bonusBalance > 0);
  const label = paused ? 'التوقعات متوقفة مؤقتًا' : slip.busy ? 'جارٍ التأكيد…' : closed ? 'بعض التوقعات مغلقة' : !state.user ? 'سجّل الدخول للتوقع' : slip.items.some(changed) ? 'قبول الأسعار الجديدة' : 'تأكيد التوقع';
  const rules = state.rules.bonus ?? { legs: 3, minOdds: 1.4 };
  const bonusNote = !eligible
    ? html`<small class="muted bonus-hint">رصيد المكافأة: ${rules.legs} مباريات، كل سعر ${rules.minOdds} أو أكثر، وعلى النتيجة أو الفرصة المزدوجة فقط.</small>`
    : slip.useBonus ? html`<small class="muted bonus-hint">سيُخصم المبلغ من حساب المكافأة، والأرباح تُضاف إلى الرصيد الرئيسي.</small>` : '';
  const bonusBox = hasBonus ? html`<label class="check bonus-check"><input type="checkbox" name="useBonus" ${slip.useBonus ? html`checked` : ''} ${eligible ? '' : html`disabled`}> استعمال رصيد المكافأة (${money(state.user.bonusBalance)} ${DZD})</label>${bonusNote}` : '';
  mount($('#slip .slip-summary'), html`
    ${bonusBox}
    ${!t.single && html`<p><span>السعر الإجمالي</span><b>${price(t.odds)}</b></p>`}
    <p><span>المبلغ الإجمالي</span><b>${money(t.cost)} ${DZD}</b></p>
    <p class="payout"><span>العائد المحتمل</span><b>${money(t.payout)} ${DZD}</b></p>
    <button class="btn primary wide" ${(slip.busy || closed || paused) && html`disabled`}>${label}</button>`);
}

async function submit() {
  if (slip.busy || slip.items.some((s) => !current(s))) return;
  if (!state.user) return hooks.onLoginNeeded();
  if (slip.items.some(changed)) {
    for (const s of slip.items) Object.assign(s, current(s));
    save();
    return refreshSlip();
  }
  const form = $('#slip form');
  if (!form.reportValidity()) return;
  slip.busy = true;
  refreshSlip();
  try {
    const { user } = await api('bets', {
      requestId, mode: slip.mode, stake: Number(slip.stake), acceptChanges: slip.accept, useBonus: slip.useBonus && bonusEligible(),
      selections: slip.items.map(({ matchId, market, selection, odds, line }) => ({ matchId, market, selection, odds, line })),
    });
    const several = slip.items.length > 1 && slip.mode === 'single';
    slip.items = [];
    slip.useBonus = false;
    slip.busy = false;
    save();
    renderSlip();
    closeSlip();
    toast(several ? 'سُجلت توقعاتك' : 'سُجل توقعك', 'good');
    hooks.onPlaced(user);
  } catch (error) {
    slip.busy = false;
    refreshSlip();
    toast(error.message, 'bad');
    if (error.status === 401) hooks.onLoginNeeded();
  }
}

export const closeSlip = () => document.body.classList.remove('slip-open');

export const slipActions = {
  'slip-open': () => document.body.classList.add('slip-open'),
  'slip-close': closeSlip,
  'slip-share': async () => {
    const code = slipCode(slip.items);
    try {
      await navigator.clipboard.writeText(code);
      toast('نُسخ رمز القسيمة', 'good');
    } catch {
      toast(code);
    }
  },
  'slip-clear': () => { slip.items = []; slip.useBonus = false; save(); renderSlip(); },
  'slip-mode': (el) => { slip.mode = el.dataset.mode; save(); renderSlip(); },
  'slip-remove': (el) => { slip.items = slip.items.filter((s) => keyOf(s) !== el.dataset.key); save(); renderSlip(); },
  'slip-stake': (el) => { slip.stake = el.dataset.value; $('#stake').value = slip.stake; save(); refreshSlip(); },
};

export const acceptsChanges = () => slip.accept;
export function setAcceptChanges(value) { slip.accept = value; save(); }

export function initSlip(callbacks) {
  hooks = callbacks;
  const el = $('#slip');
  el.addEventListener('input', (event) => {
    if (!event.target.name || event.target.name === 'code') return;
    if (event.target.name === 'stake') slip.stake = event.target.value;
    if (event.target.name === 'accept') slip.accept = event.target.checked;
    if (event.target.name === 'useBonus') slip.useBonus = event.target.checked;
    save();
    refreshSlip();
  });
  el.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!event.target.matches('.slip-load')) return submit();
    const added = loadCode(event.target.code.value);
    toast(added ? `أُضيف ${added} إلى القسيمة` : 'لا يوجد في الرمز توقع متاح', added ? 'good' : 'bad');
  });
  // A link like daily.html?code=... fills the slip and opens it.
  const code = new URLSearchParams(location.search).get('code');
  if (!code) return;
  const added = loadCode(code);
  if (added) document.body.classList.add('slip-open');
  toast(added ? `أُضيف ${added} إلى القسيمة` : 'لا يوجد في الرمز توقع متاح', added ? 'good' : 'bad');
  const url = new URL(location.href);
  url.searchParams.delete('code');
  history.replaceState(null, '', url.pathname + url.search + url.hash);
}
