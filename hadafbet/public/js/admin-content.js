import { DZD, api, html, money, shortDate, toast } from './util.js';
import { SITE_DEFAULTS, byStatus, leagueName, state } from './state.js';
import { CURRENCIES, DEPOSIT_METHODS } from './shared/deposits.js';

const when = (at) => html`<bdi dir="ltr">${shortDate(at)}</bdi>`;
const input = (name, label, value = '', attrs = '') => html`<div class="field"><label for="f-${name}">${label}</label><input id="f-${name}" name="${name}" value="${value}" dir="auto" aria-describedby="e-${name}" ${attrs}><small id="e-${name}"></small></div>`;
const area = (name, label, value = '', rows = 3) => html`<div class="field"><label for="f-${name}">${label}</label><textarea id="f-${name}" name="${name}" rows="${rows}" aria-describedby="e-${name}">${value}</textarea><small id="e-${name}"></small></div>`;
const check = (name, value, label, on) => html`<label class="check"><input type="checkbox" name="${name}" value="${value}" ${on && html`checked`}> ${label}</label>`;
const form = (kind, title, body, button = 'حفظ', id = '') => html`<form class="panel" data-form="${kind}" data-id="${id}" novalidate><h2>${title}</h2>${body}<p class="form-error" role="alert"></p><button class="btn primary">${button}</button></form>`;

const SECTION_NAMES = { daily: 'تراكمي اليوم', results: 'النتائج', games: 'الألعاب', favorites: 'المفضلة', referrals: 'الإحالة', promo: 'أكواد الهدايا', support: 'الدعم' };
const REPLY_PRESETS = [
  ['شكر وتأكيد', 'شكرًا لتواصلك. تحققنا من طلبك وسنوافيك بالتفاصيل قريبًا.'],
  ['طلب الوصل', 'يرجى إرسال صورة الوصل ورقم المعرّف في رسالة جديدة.'],
  ['إضافة الرصيد', 'تمت إضافة المبلغ إلى رصيدك. نتمنى لك التوفيق.'],
  ['معرّف مستعمل', 'هذا المعرّف مستعمل من قبل. لكل عملية تحويل معرّف واحد يُستعمل مرة واحدة فقط.'],
];
const GAME_NAMES = { rocket: 'كراش', dice: 'النرد', penalty: 'ضربة جزاء', blackjack: 'بلاك جاك', 'phaser-slots': 'سلوتس الفيديو', 'chicken-road': 'تشيكن رود' };

export const panels = {
  content(d) {
    const s = { ...SITE_DEFAULTS, ...d.site };
    const open = byStatus('upcoming').filter((m) => m.markets.h2h).slice(0, 60);
    const names = [...new Set([...byStatus('live'), ...byStatus('upcoming')].map((m) => m.league))];
    return html`${form('site', 'الواجهة', [
      input('announcement', 'إعلان أعلى كل صفحة (اتركه فارغًا لإخفائه)', s.announcement, html`maxlength="200"`),
      input('bannerTitle', 'عنوان اللافتة', s.banner.title, html`maxlength="60"`),
      input('bannerText', 'نص اللافتة', s.banner.text, html`maxlength="120"`),
      area('topLeagues', 'أهم البطولات، واحدة في كل سطر وبالترتيب', s.topLeagues.join('\n'), 6),
      names.length > 0 && html`<details><summary>أسماء البطولات المتاحة الآن</summary><p dir="ltr">${names.map((n) => html`${n}<br>`)}</p></details>`,
    ])}
    ${form('switches', 'التشغيل والإيقاف', [
      check('bettingOpen', '1', 'التوقع على المباريات مفتوح', s.bettingOpen),
      html`<h3>أقسام القائمة الظاهرة</h3><div class="checks">${Object.entries(SECTION_NAMES).map(([id, name]) => check('shown', id, name, !s.hidden.includes(id)))}</div>`,
      html`<h3>الألعاب المشغلة</h3><div class="checks">${Object.entries(GAME_NAMES).map(([id, name]) => check('games', id, name, !s.disabledGames.includes(id)))}</div>`,
    ])}
    ${form('daily', 'تراكمي اليوم (حتى 12، وبلا اختيار يُملأ تلقائيًا)', open.length
      ? html`<div class="checks scroll">${open.map((m) => check('daily', m.id, html`<bdi>${m.home} - ${m.away}</bdi> <small class="muted">${leagueName(m.league)}</small>`, s.daily.includes(m.id)))}</div>`
      : html`<p class="empty">لا توجد مباريات قادمة الآن.</p>`)}
    ${form('contact', 'الدعم والمعلومات', [
      input('email', 'بريد الدعم', s.support.email, html`type="email"`),
      input('telegram', 'معرّف تيليغرام', s.support.telegram, html`maxlength="33"`),
      area('info', 'نص صفحة المعلومات', s.info, 6),
    ])}
    ${form('deposit', 'حسابات الدفع', [
      html`<p class="lead">رقم الحساب أو المحفظة الذي يحوّل إليه اللاعب في كل طريقة. اتركه فارغًا لإيقاف الطريقة.</p>`,
      ...DEPOSIT_METHODS.map((m, i) => input(`pay-${i}`, `${m.name} (${CURRENCIES[m.currency].label})`, s.depositAccounts?.[m.name] ?? '', html`maxlength="60" dir="ltr"`)),
    ])}`;
  },
  messages: (d) => html`${form('message', 'رسالة إلى كل المستخدمين', [
      input('title', 'العنوان', '', html`maxlength="80"`), area('body', 'النص'), input('link', 'صفحة يفتحها الزر (اختياري، مثل promo.html)'),
    ], 'إرسال')}
    ${d.messages.map((m) => html`<article class="panel message"><time class="muted">${when(m.created_at)}</time><h2><bdi>${m.title}</bdi></h2><p dir="auto">${m.body}</p>
      <button class="btn" data-action="drop" data-id="${m.id}">حذف</button></article>`)}`,
  support: (d) => (d.tickets.length ? html`${d.tickets.map((t) => form('reply', html`<bdi>${t.username}</bdi> · <small class="muted">${when(t.created_at)}</small>`,
      [html`<p dir="auto">${t.body}</p>`,
        html`<div class="chips presets" aria-label="ردود جاهزة">${REPLY_PRESETS.map(([label, text]) => html`<button type="button" class="btn" data-action="ticket-preset" data-text="${text}">${label}</button>`)}</div>`,
        area(`reply`, 'الرد', t.reply ?? '')], t.reply ? 'تعديل الرد' : 'إرسال الرد', t.id))}`
    : html`<p class="empty box">لا توجد أسئلة.</p>`),
  promos: (d) => html`${form('promo', 'رمز هدية جديد', [
      input('code', 'الرمز', '', html`maxlength="16"`), input('points', 'المبلغ (د.ج، حتى 5000)', '500', html`type="number"`),
      input('maxUses', 'عدد المستخدمين', '100', html`type="number"`), input('days', 'صالح لمدة (أيام)', '7', html`type="number"`),
    ], 'إنشاء')}
    <section class="panel"><h2>الرموز</h2>${d.promos.length ? html`<div class="table-wrap"><table><thead><tr><th>الرمز</th><th>المبلغ (د.ج)</th><th>الاستعمال</th><th>ينتهي</th><th></th></tr></thead>
      <tbody>${d.promos.map((p) => html`<tr><td dir="ltr">${p.code}</td><td>${money(p.amount)} ${DZD}</td><td>${p.uses} / ${p.max_uses}</td><td>${when(p.expires_at)}</td>
        <td><button class="btn" data-action="promo-toggle" data-code="${p.code}" data-active="${p.active ? '' : '1'}">${p.active ? 'إيقاف' : 'تشغيل'}</button></td></tr>`)}</tbody></table></div>`
      : html`<p class="empty">لا توجد رموز بعد.</p>`}</section>`,
};

const values = (el) => Object.fromEntries(new FormData(el));
const checked = (el, name) => new FormData(el).getAll(name);
const site = async (patch) => { state.site = { ...SITE_DEFAULTS, ...(await api('admin/site', patch)).site }; };

const SAVE = {
  site: (el) => { const v = values(el); return site({ announcement: v.announcement, banner: { title: v.bannerTitle, text: v.bannerText }, topLeagues: v.topLeagues.split('\n').map((s) => s.trim()).filter(Boolean) }); },
  switches: (el) => site({
    bettingOpen: checked(el, 'bettingOpen').length > 0,
    hidden: Object.keys(SECTION_NAMES).filter((id) => !checked(el, 'shown').includes(id)),
    disabledGames: Object.keys(GAME_NAMES).filter((id) => !checked(el, 'games').includes(id)),
  }),
  daily: (el) => site({ daily: checked(el, 'daily') }),
  contact: (el) => { const v = values(el); return site({ support: { email: v.email, telegram: v.telegram }, info: v.info }); },
  deposit: (el) => {
    const v = values(el);
    return site({ depositAccounts: Object.fromEntries(DEPOSIT_METHODS.map((m, i) => [m.name, v[`pay-${i}`] ?? ''])) });
  },
  message: (el) => api('admin/messages', values(el)),
  reply: (el) => api(`admin/tickets/${el.dataset.id}`, values(el)),
  promo: (el) => api('admin/promos', values(el)),
  'chicken-config': (el) => {
    const v = values(el);
    return api('admin/chicken-road/config', {
      rtp: Number(v.rtp), lanes: Number(v.lanes), chanceMin: Number(v.chanceMin), chanceMax: Number(v.chanceMax),
      difficulties: { easy: Number(v.easy), medium: Number(v.medium), hard: Number(v.hard), custom: Number(v.custom) },
    });
  },
};

export async function saveContent(el) {
  await SAVE[el.dataset.form](el);
  toast('تم الحفظ', 'good');
}
