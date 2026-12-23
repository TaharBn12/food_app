import { $, $$, api, html, shortDate, store, toast } from '../util.js';
import { state } from '../state.js';
import { icon } from '../icons.js';
import { prefs, savePrefs } from '../prefs.js';
import { acceptsChanges, setAcceptChanges } from '../slip.js';
import { draw, start } from '../shell.js';

const row = (sign, label, note, control, tag = 'div', attrs = '') => {
  const body = html`<span class="disc">${icon(sign)}</span><span><strong>${label}</strong>${note && html`<small>${note}</small>`}</span>${control}`;
  if (tag === 'a') return html`<li><a href="${attrs}">${body}</a></li>`;
  if (tag === 'button') return html`<li><button data-action="${attrs}">${body}</button></li>`;
  return html`<li><div>${body}</div></li>`;
};
const link = (href, sign, label, note) => row(sign, label, note, icon('next'), 'a', href);
const press = (action, sign, label, note) => row(sign, label, note, '', 'button', action);
const toggle = (action, label, on) => html`<button class="switch-btn" role="switch" aria-checked="${on}" aria-label="${label}" data-action="${action}"></button>`;
const group = (title, items) => html`<h2 class="group">${title}</h2><ul class="tiles joined">${items}</ul>`;

/** "Chrome · Android" from a browser's own description. */
const device = (agent) => [
  /Edg\//.test(agent) ? 'Edge' : /Firefox\//.test(agent) ? 'Firefox' : /Chrome\//.test(agent) ? 'Chrome' : /Safari\//.test(agent) ? 'Safari' : 'متصفح',
  /iPhone|iPad/.test(agent) ? 'iOS' : /Android/.test(agent) ? 'Android' : /Windows/.test(agent) ? 'Windows' : /Mac OS/.test(agent) ? 'macOS' : /Linux/.test(agent) ? 'Linux' : '',
].filter(Boolean).join(' · ');

let logins = null;

function view() {
  const { user } = state;
  return html`
    ${user && group('إدارة الحساب', [link('account.html', 'user', 'الملف الشخصي'), link('wallet.html', 'wallet', 'المحفظة وسجل العمليات')])}
    ${user && group('الأمان', [
      link('account.html#password', 'lock', 'كلمة المرور'),
      press('logins', 'list', 'سجل الدخول', logins && (logins.length ? html`${logins.map((l) => html`<span><bdi>${device(l.agent)}</bdi> — <bdi>${shortDate(l.at)}</bdi></span>`)}` : 'لا يوجد سجل بعد')),
      press('end-others', 'logout', 'إخراج الأجهزة الأخرى', 'يبقى هذا الجهاز فقط'),
    ])}
    ${group('إعدادات التوقع', [
      row('percent', 'قبول تغيّر الأسعار', 'دون طلب تأكيد', toggle('accept', 'قبول تغيّر الأسعار', acceptsChanges())),
      html`<li><form class="stakes" novalidate><label>المبالغ السريعة</label><div>${prefs.stakes.map((n, i) => html`<input name="s${i}" type="number" min="10" value="${n}" aria-label="المبلغ ${i + 1}" required>`)}<button class="btn">حفظ</button></div></form></li>`,
    ])}
    ${group('إعدادات الموقع', [
      row('list', 'نوع الأسعار', '', html`<select id="odds-type" aria-label="نوع الأسعار">${[['decimal', 'عشري 2.50'], ['fraction', 'كسري 3/2'], ['american', 'أمريكي +150']].map(([v, name]) => html`<option value="${v}" ${prefs.odds === v && html`selected`}>${name}</option>`)}</select>`),
      row('moon', 'المظهر الداكن', '', toggle('dark', 'المظهر الداكن', prefs.dark)),
    ])}
    ${group('إضافي', [
      press('share', 'share', 'مشاركة الموقع'),
      press('clear', 'trash', 'مسح البيانات المحفوظة', 'المفضلة والقسيمة والتفضيلات في هذا المتصفح'),
      link('info.html', 'info', 'معلومات وشروط'),
      user && press('logout', 'logout', 'الخروج من الحساب'),
    ])}`;
}

document.addEventListener('change', (event) => {
  if (event.target.id !== 'odds-type') return;
  savePrefs({ odds: event.target.value });
  toast('حُفظ نوع الأسعار', 'good');
});

start({
  parent: 'menu',
  render: view,
  submit(form) {
    const stakes = $$('input', form).map((el) => Number(el.value));
    if (!stakes.every((n) => n >= 10 && n <= 50_000)) return toast('كل مبلغ من 10 إلى 50000', 'bad');
    savePrefs({ stakes });
    toast('حُفظت المبالغ', 'good');
  },
  actions: {
    accept: () => { setAcceptChanges(!acceptsChanges()); draw(); },
    dark: () => { savePrefs({ dark: !prefs.dark }); draw(); $('[data-action=dark]').focus(); },
    async logins() { logins = (await api('logins')).logins; draw(); },
    async 'end-others'() {
      if (!confirm('إخراج كل الأجهزة الأخرى من حسابك؟')) return;
      await api('sessions/end-others', {});
      toast('خرجت الأجهزة الأخرى', 'good');
    },
    async share() {
      const url = new URL('index.html', location.href).href;
      try {
        if (navigator.share) await navigator.share({ title: 'هدف بت', url });
        else { await navigator.clipboard.writeText(url); toast('نُسخ رابط الموقع', 'good'); }
      } catch (error) {
        if (error.name !== 'AbortError') toast(url);
      }
    },
    clear() {
      if (!confirm('مسح المفضلة والقسيمة والتفضيلات من هذا المتصفح؟')) return;
      for (const key of ['hb_fav', 'hb_slip', 'hb_prefs', 'hb_pins', 'hb_viewed', 'hb_game_stake']) store.write(key, null);
      location.reload();
    },
  },
});
