import { $, api, html, points, store, toast } from './util.js';
import { state } from './state.js';

const art = {
  rocket: html`<svg viewBox="0 0 120 70" aria-hidden="true"><path d="M8 62C46 60 78 48 98 16" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"/><path d="M106 4 84 14l14 10z" fill="currentColor"/></svg>`,
  dice: html`<svg viewBox="0 0 120 70" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="4"><rect x="22" y="12" width="44" height="44" rx="9"/><rect x="74" y="22" width="34" height="34" rx="7"/></g><g fill="currentColor"><circle cx="34" cy="24" r="4"/><circle cx="44" cy="34" r="4"/><circle cx="54" cy="44" r="4"/><circle cx="84" cy="46" r="3.4"/><circle cx="98" cy="32" r="3.4"/></g></svg>`,
  penalty: html`<svg viewBox="0 0 120 70" aria-hidden="true"><path d="M16 60V10h88v50" fill="none" stroke="currentColor" stroke-width="4"/><path d="M16 26h88M16 43h88M38 10v50M60 10v50M82 10v50" stroke="currentColor" opacity=".3"/><circle cx="84" cy="26" r="9" fill="currentColor"/></svg>`,
};
const GAMES = {
  rocket: { name: 'الصاروخ', text: 'اختر المضاعف قبل أن ينفجر', go: 'أطلق' },
  dice: { name: 'النرد', text: 'حدد نسبة فوزك بنفسك', go: 'ارمِ النرد' },
  penalty: { name: 'ضربة جزاء', text: 'سدد بعيدًا عن الحارس', go: 'سدد' },
};
const cards = () => html`<div class="games">${Object.entries(GAMES).map(([id, g]) => html`<a class="game-card ${id}" href="/games/${id}">
  <span class="game-art">${art[id]}</span><strong>${g.name}</strong><span>${g.text}</span></a>`)}</div>`;

export const gamesStrip = () => html`<div class="section-head"><h2>الألعاب</h2><a href="/games">كل الألعاب</a></div>${cards()}`;
export const gamesView = () => html`<h1>الألعاب</h1><p class="lead">النتيجة تُحسب في الخادم. متوسط العائد نحو 97% من النقاط الملعوبة.</p>${cards()}`;

const CORNERS = { right: 'اليمين', center: 'الوسط', left: 'اليسار' };

const stages = {
  rocket: html`<div class="stage rocket"><svg viewBox="0 0 400 180" preserveAspectRatio="none" aria-hidden="true"><path id="trail" d="M0 180"/></svg><output id="big">1.00×</output></div>
    <label for="target">اسحب نقاطك عند المضاعف</label><input id="target" type="number" inputmode="decimal" min="1.1" max="100" step="0.01" value="2.00" required>`,
  dice: html`<div class="stage dice"><output id="big">–</output><div class="dice-track" dir="ltr"><i id="zone"></i><b id="pin" hidden></b></div></div>
    <label for="chance">نسبة الفوز: <b id="chance-text"></b></label><input id="chance" type="range" min="5" max="90" value="50">`,
  penalty: html`<div class="stage penalty"><div class="net">${Object.entries(CORNERS).map(([id, name]) => html`<label><input type="radio" name="corner" value="${id}" ${id === 'right' && html`checked`}><span>${name}</span></label>`)}
    <i id="keeper" aria-hidden="true"></i></div></div>`,
};

export function gameView(id) {
  if (!Object.hasOwn(GAMES, id)) return html`<h1>اللعبة غير موجودة</h1><a class="btn" href="/games">كل الألعاب</a>`;
  const g = GAMES[id];
  return html`<a class="back" href="/games">→ كل الألعاب</a><h1>${g.name}</h1>
    <form class="panel game" data-form="game" data-game="${id}">${stages[id]}
      <p id="result" role="status">${g.text}</p>
      <label for="game-stake">المبلغ بالنقاط</label>
      <input id="game-stake" type="number" inputmode="decimal" min="10" step="any" value="${store.read('hb_game_stake', 100)}" required>
      ${state.user ? html`<button class="btn primary wide">${g.go}</button>` : html`<a class="btn primary wide" href="/login">سجّل الدخول للعب</a>`}
      <p class="muted" id="win-line"></p></form>`;
}

export function updateGameForm() {
  const form = $('[data-form=game]');
  if (!form) return;
  const stake = Number($('#game-stake').value) || 0;
  let multiplier = 1.45;
  if (form.dataset.game === 'dice') {
    const chance = Number($('#chance').value);
    multiplier = Math.floor(9700 / chance) / 100;
    $('#chance-text').textContent = `${chance}%`;
    $('#zone').style.width = `${chance}%`;
  }
  if (form.dataset.game === 'rocket') multiplier = Number($('#target').value) || 0;
  $('#win-line').textContent = `العائد عند الفوز: ${points(Math.floor(stake * multiplier * 100 + 1e-6))} نقطة`;
}

function flyRocket(end) {
  const big = $('#big'), trail = $('#trail');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const duration = still ? 0 : Math.min(3500, 600 + Math.log(end) * 1300);
  return new Promise((done) => {
    const start = performance.now();
    const frame = (now) => {
      const f = duration ? Math.min(1, Math.max(0, now - start) / duration) : 1;
      big.textContent = `${Math.exp(Math.log(end) * f).toFixed(2)}×`;
      trail.setAttribute('d', `M0 178 Q ${200 * f} 178 ${380 * f} ${178 - 160 * f * f}`);
      if (f < 1 && big.isConnected) requestAnimationFrame(frame);
      else done();
    };
    frame(start);
  });
}

const inputs = {
  rocket: () => ({ target: $('#target').value }),
  dice: () => ({ chance: Number($('#chance').value) }),
  penalty: () => ({ corner: $('[name=corner]:checked').value }),
};
const reveals = {
  async rocket({ crash, target }, won) {
    await flyRocket(Math.min(crash, target));
    return won ? `سحبت عند ×${target.toFixed(2)}، وانفجر عند ×${crash.toFixed(2)}` : `انفجر الصاروخ عند ×${crash.toFixed(2)}`;
  },
  dice({ roll, chance }) {
    $('#big').textContent = roll;
    $('#pin').hidden = false;
    $('#pin').style.left = `${roll}%`;
    return `الرقم ${roll}، وتفوز حتى ${chance}`;
  },
  penalty({ keeper }, won) {
    $('#keeper').className = keeper;
    return won ? `هدف! الحارس ارتمى نحو ${CORNERS[keeper]}` : 'صدّها الحارس';
  },
};

export async function playGame(form, onBalance) {
  const id = form.dataset.game;
  const stake = Number($('#game-stake').value);
  const input = inputs[id]();
  const result = $('#result');
  store.write('hb_game_stake', stake);
  result.className = '';
  result.textContent = '…';
  try {
    const { outcome, payout, balance } = await api(`games/${id}`, { stake, ...input });
    if (form.isConnected) {
      const text = await reveals[id](outcome, payout > 0);
      result.className = payout ? 'won' : 'lost';
      result.textContent = `${text}. ${payout ? `العائد ${points(payout)}` : `خسرت ${points(stake * 100)}`} نقطة`;
    }
    onBalance(balance);
  } catch (error) {
    result.textContent = GAMES[id].text;
    toast(error.message, 'bad');
  }
}
