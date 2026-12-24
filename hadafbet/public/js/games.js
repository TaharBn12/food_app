import { $, DZD, api, html, money, store, toast } from './util.js';
import { state } from './state.js';
import { setBalance } from './shell.js';
import { diceTable, throwDice } from './dice3d.js';
import { kick, penaltyStage } from './penalty.js';
import { DICE_PAYS } from './shared/games.js';

const GAMES = {
  rocket: { name: 'كراش', text: 'اسحب قبل أن ينفجر' },
  dice: { name: 'النرد', text: 'ارمِ نردين وتوقع المجموع', go: 'ارمِ النردين' },
  penalty: { name: 'ضربة جزاء', text: 'اختر الزاوية وسدد بعيدًا عن الحارس', go: 'سدد' },
  slots: { name: 'سلوتس', text: '5 بكرات، 20 خط، wild و scatter', go: 'دوّر' },
};
export const gameCards = () => html`<div class="games">${Object.entries(GAMES).filter(([id]) => !state.site.disabledGames.includes(id)).map(([id, g]) => html`<a class="game-card ${id}" href="${id}.html">
  <img src="img/${id}.webp" alt="" width="420" height="420"><strong>${g.name}</strong><span>${g.text}</span></a>`)}</div>`;

const CORNERS = { right: 'اليمين', center: 'الوسط', left: 'اليسار' };
const DICE_PICKS = { under: 'أقل من 7', seven: 'يساوي 7', over: 'أكثر من 7' };

const stages = {
  dice: () => html`<div class="stage dice">${diceTable()}<output id="big" role="status"></output></div>
    <div class="dice-past" dir="ltr"></div>
    <div class="dice-picks">${Object.entries(DICE_PICKS).map(([id, name]) => html`<label><input type="radio" name="pick" value="${id}" ${id === 'under' && html`checked`}><span><strong>${name}</strong><small dir="ltr">×${DICE_PAYS[id]}</small></span></label>`)}</div>`,
  penalty: () => html`${penaltyStage()}<div class="dice-past" dir="ltr"></div>`,
};

function gameView(id) {
  const g = GAMES[id];
  if (state.site.disabledGames.includes(id)) return html`<p class="empty box">هذه اللعبة متوقفة مؤقتًا.</p>`;
  return html`<form class="panel game" data-form="game" data-game="${id}">${stages[id]()}
      <p id="result" role="status">${g.text}</p>
      <label for="game-stake">المبلغ (د.ج)</label>
      <input id="game-stake" type="number" inputmode="decimal" min="10" step="any" value="${store.read('hb_game_stake', 100)}" required>
      ${state.user ? html`<button class="btn primary wide">${g.go}</button>` : html`<a class="btn primary wide" href="login.html?next=${id}.html">سجّل الدخول للعب</a>`}
      <p class="muted" id="win-line"></p></form>`;
}

function updateGameForm() {
  const form = $('[data-form=game]');
  if (!form) return;
  const stake = Number($('#game-stake').value) || 0;
  let multiplier = 1.45;
  if (form.dataset.game === 'dice') multiplier = DICE_PAYS[$('[name=pick]:checked').value];
  $('#win-line').textContent = `العائد عند الفوز: ${money(Math.floor(stake * multiplier * 100 + 1e-6))} ${DZD}`;
}

const inputs = {
  dice: () => ({ pick: $('[name=pick]:checked').value }),
  penalty: () => ({ corner: $('[name=corner]:checked').value }),
};
const reveals = {
  async dice({ dice }) {
    const sum = dice[0] + dice[1];
    const big = $('#big');
    big.textContent = '';
    await throwDice($('.dice-table'), dice);
    big.textContent = sum;
    const past = $('.dice-past');
    past.insertAdjacentHTML('afterbegin', `<span>${sum}</span>`);
    while (past.children.length > 12) past.lastElementChild.remove();
    return `${dice[0]} + ${dice[1]} = ${sum}`;
  },
  async penalty({ corner, keeper }, won) {
    await kick($('.pitch'), corner, keeper, won);
    const past = $('.dice-past');
    past.insertAdjacentHTML('afterbegin', `<span>${won ? '⚽' : '✋'}</span>`);
    while (past.children.length > 12) past.lastElementChild.remove();
    return won ? `هدف! الحارس ذهب نحو ${CORNERS[keeper]}` : 'صدّها الحارس';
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
      result.textContent = `${text}. ${payout ? `العائد ${money(payout)}` : `خسرت ${money(stake * 100)}`} ${DZD}`;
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
