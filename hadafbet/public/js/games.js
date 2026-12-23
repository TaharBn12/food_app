import { $, api, html, points, store, toast } from './util.js';
import { state } from './state.js';
import { setBalance } from './shell.js';

const GAMES = {
  rocket: { name: 'كراش', text: 'اسحب قبل أن ينفجر' },
  dice: { name: 'النرد', text: 'حدد نسبة فوزك بنفسك', go: 'ارمِ النرد' },
  penalty: { name: 'ضربة جزاء', text: 'سدد بعيدًا عن الحارس', go: 'سدد' },
};
export const gameCards = () => html`<div class="games">${Object.entries(GAMES).filter(([id]) => !state.site.disabledGames.includes(id)).map(([id, g]) => html`<a class="game-card ${id}" href="${id}.html">
  <img src="img/${id}.webp" alt="" width="420" height="420"><strong>${g.name}</strong><span>${g.text}</span></a>`)}</div>`;

const CORNERS = { right: 'اليمين', center: 'الوسط', left: 'اليسار' };

const stages = {
  dice: html`<div class="stage dice"><output id="big">–</output><div class="dice-track" dir="ltr"><i id="zone"></i><b id="pin" hidden></b></div></div>
    <label for="chance">نسبة الفوز: <b id="chance-text"></b></label><input id="chance" type="range" min="5" max="90" value="50">`,
  penalty: html`<div class="stage penalty"><div class="net">${Object.entries(CORNERS).map(([id, name]) => html`<label><input type="radio" name="corner" value="${id}" ${id === 'right' && html`checked`}><span>${name}</span></label>`)}
    <i id="keeper" aria-hidden="true"></i></div></div>`,
};

function gameView(id) {
  const g = GAMES[id];
  if (state.site.disabledGames.includes(id)) return html`<p class="empty box">هذه اللعبة متوقفة مؤقتًا.</p>`;
  return html`<form class="panel game" data-form="game" data-game="${id}">${stages[id]}
      <p id="result" role="status">${g.text}</p>
      <label for="game-stake">المبلغ بالنقاط</label>
      <input id="game-stake" type="number" inputmode="decimal" min="10" step="any" value="${store.read('hb_game_stake', 100)}" required>
      ${state.user ? html`<button class="btn primary wide">${g.go}</button>` : html`<a class="btn primary wide" href="login.html?next=${id}.html">سجّل الدخول للعب</a>`}
      <p class="muted" id="win-line"></p></form>`;
}

function updateGameForm() {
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
  $('#win-line').textContent = `العائد عند الفوز: ${points(Math.floor(stake * multiplier * 100 + 1e-6))} نقطة`;
}

const inputs = {
  dice: () => ({ chance: Number($('#chance').value) }),
  penalty: () => ({ corner: $('[name=corner]:checked').value }),
};
const reveals = {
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

async function playGame(form) {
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
    setBalance(balance);
  } catch (error) {
    result.textContent = GAMES[id].text;
    toast(error.message, 'bad');
  }
}

/** Options for shell.start() that turn a page into one game. */
export function gamePage(id) {
  document.querySelector('#view').addEventListener('input', updateGameForm);
  return { parent: 'games', render: () => gameView(id), after: updateGameForm, submit: playGame };
}
