/** Ways to get more points. All are free: points cannot be bought or cashed out. */
import { DEMO, api, html, points, toast } from '../util.js';
import { shows, state } from '../state.js';
import { icon } from '../icons.js';
import { reload, setBalance, start } from '../shell.js';

const strip = (href, tone, signs, question, call) => html`<a class="help-strip ${tone}" href="${href}">
  <span class="signs">${signs.map((sign) => html`<i>${icon(sign)}</i>`)}</span><span><small>${question}</small><strong>${call}</strong></span></a>`;

/** A card of the grid: a link, or a button when `action` is given. */
const way = ({ sign, mark, name, ribbon, href, action, off }) => {
  const body = html`${ribbon && html`<em>${ribbon}</em>`}<span class="way-mark">${icon(sign)}<b>${mark}</b></span><span>${name}</span>`;
  return action
    ? html`<button class="way" data-action="${action}" ${off && html`disabled`}>${body}</button>`
    : html`<a class="way" href="${href}">${body}</a>`;
};

function view() {
  const { user } = state;
  const low = user.balance < 10_000; // the server allows a refill under 100 points, once a day
  const support = !DEMO && shows('support');
  const ways = [
    { sign: 'wallet', mark: '1,000', name: 'تعبئة مجانية', ribbon: low && 'متاحة', action: 'refill', off: !low },
    !DEMO && shows('promo') && { sign: 'gift', mark: 'CODE', name: 'كود الهدية', ribbon: 'هدية', href: 'promo.html' },
    !DEMO && shows('referrals') && { sign: 'referrals', mark: '+500', name: 'دعوة صديق', href: 'referrals.html' },
    { sign: 'football', mark: '1X2', name: 'توقّع واربح', href: 'upcoming.html' },
  ].filter(Boolean);
  return html`<section class="panel account-line"><span>رقم الحساب <bdi>${user.id}</bdi></span><button class="btn" data-action="copy-id">نسخ</button></section>
    ${support && strip('support.html', 'dark', ['mail', 'support'], 'واجهت مشكلة في رصيدك؟', 'تواصل مع فريق الدعم')}
    <section class="panel ways"><h2>طرق الحصول على النقاط</h2><div>${ways.map(way)}</div>
      <p class="muted">رصيدك ${points(user.balance)} نقطة. التعبئة المجانية متاحة عندما ينزل عن 100 نقطة، مرة كل 24 ساعة.</p></section>
    <p class="muted">النقاط افتراضية للتسلية فقط: لا تُشترى ولا تُسحب، ولا يطلب منك الموقع أي مال.</p>`;
}

start({
  auth: 'user',
  parent: 'menu',
  render: view,
  actions: {
    async refill() {
      setBalance((await api('wallet/refill', {})).balance);
      toast('أُضيفت النقاط إلى رصيدك', 'good');
      await reload();
    },
    async 'copy-id'() {
      const id = String(state.user.id);
      try { await navigator.clipboard.writeText(id); toast('تم النسخ', 'good'); } catch { toast(id); }
    },
  },
});
