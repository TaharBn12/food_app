import { randomInt } from 'node:crypto';
import { AppError } from '../errors.js';
import { parseStake } from '../shared/bets.js';

const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const SUITS = ['♠', '♥', '♦', '♣'];
const VALUES = { A: 11, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, '10': 10, J: 10, Q: 10, K: 10 };
const DECKS = 6;
const MIN_STAKE = 1000; // hundredths (10 DZD)
const BLACKJACK_PAYOUT = 2.5; // stake returned + 3:2

function newShoe() {
  const shoe = [];
  for (let d = 0; d < DECKS; d++) for (const s of SUITS) for (const r of RANKS) shoe.push({ r, s });
  for (let i = shoe.length - 1; i > 0; i--) {
    const j = randomInt(0, i + 1);
    [shoe[i], shoe[j]] = [shoe[j], shoe[i]];
  }
  return shoe;
}

export function handValue(cards) {
  let total = 0;
  let aces = 0;
  for (const c of cards) {
    total += VALUES[c.r];
    if (c.r === 'A') aces++;
  }
  while (total > 21 && aces > 0) { total -= 10; aces--; }
  return total;
}

function draw(deck) {
  if (!deck.length) deck.push(...newShoe());
  return deck.pop();
}

function playDealer(state) {
  while (handValue(state.dealer) < 17) state.dealer.push(draw(state.deck));
}

function publicHand(hand) {
  if (!hand) return null;
  const done = hand.status === 'done';
  const dealer = done ? hand.dealer : [hand.dealer[0]];
  return {
    stake: hand.stake,
    totalBet: hand.totalBet ?? hand.stake * (hand.doubled ? 2 : 1),
    player: hand.player,
    dealer,
    dealerHidden: !done,
    playerTotal: handValue(hand.player),
    dealerTotal: done ? handValue(hand.dealer) : null,
    doubled: hand.doubled,
    status: hand.status,
    result: hand.result ?? null,
    payout: hand.payout ?? 0,
  };
}

export function createBlackjack(db, wallet, auth) {
  async function readHand(userId, lock = false) {
    const row = await db.get(`SELECT state FROM blackjack_hands WHERE user_id = $1${lock ? ' FOR UPDATE' : ''}`, userId);
    return row ? row.state : null;
  }

  async function saveHand(userId, hand) {
    await db.run(
      `INSERT INTO blackjack_hands (user_id, state, updated_at) VALUES ($1,$2,$3)
       ON CONFLICT (user_id) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at`,
      userId, JSON.stringify(hand), Date.now(),
    );
  }

  /** Grades the hand, pays the wallet, records the round and clears the table. Call inside a transaction. */
  async function finish(userId, hand) {
    const state = { ...hand, status: 'done' };
    if (handValue(state.player) <= 21) playDealer(state);
    const totalBet = state.stake * (state.doubled ? 2 : 1);
    const p = handValue(state.player);
    const d = handValue(state.dealer);
    let result;
    let payout;
    if (state.playerBlackjack) {
      if (state.dealerBlackjack) { result = 'push'; payout = totalBet; }
      else { result = 'blackjack'; payout = Math.floor(totalBet * BLACKJACK_PAYOUT + 1e-9); }
    } else if (p > 21) { result = 'lose'; payout = 0; }
    else if (state.dealerBlackjack) { result = 'lose'; payout = 0; }
    else if (d > 21 || p > d) { result = 'win'; payout = totalBet * 2; }
    else if (p === d) { result = 'push'; payout = totalBet; }
    else { result = 'lose'; payout = 0; }

    if (payout > 0) await wallet.move(userId, payout, 'blackjack_win', `blackjack:${Date.now()}`);
    await db.run(
      'INSERT INTO game_rounds (user_id, game, stake, payout, outcome, created_at) VALUES ($1,$2,$3,$4,$5,$6)',
      userId, 'blackjack', totalBet, payout, JSON.stringify({
        player: state.player, dealer: state.dealer, playerTotal: p, dealerTotal: d,
        doubled: state.doubled, result, blackjack: state.playerBlackjack,
      }), Date.now(),
    );
    await db.run('DELETE FROM blackjack_hands WHERE user_id = $1', userId);
    return { ...state, totalBet, payout, result };
  }

  const response = async (userId, hand) => ({
    hand: publicHand(hand),
    balance: (await auth.userById(userId)).balance,
  });

  async function deal(userId, body) {
    const stake = parseStake(body.stake);
    if (stake < MIN_STAKE) throw new AppError('الحد الأدنى 10 د.ج', 400);
    const hand = await db.tx(async () => {
      const existing = await readHand(userId, true);
      if (existing && existing.status === 'player') throw new AppError('لديك جولة جارية. أكملها أولًا', 409);
      await wallet.move(userId, -stake, 'blackjack_bet', `blackjack:${Date.now()}`);
      const deck = newShoe();
      const player = [draw(deck), draw(deck)];
      const dealer = [draw(deck), draw(deck)];
      const state = {
        stake, deck, player, dealer, doubled: false, status: 'player',
        playerBlackjack: handValue(player) === 21,
        dealerBlackjack: handValue(dealer) === 21,
      };
      if (state.playerBlackjack || state.dealerBlackjack) return finish(userId, state);
      await saveHand(userId, state);
      return state;
    });
    return response(userId, hand);
  }

  async function hit(userId) {
    const hand = await db.tx(async () => {
      const state = await readHand(userId, true);
      if (!state || state.status !== 'player') throw new AppError('لا توجد جولة جارية', 409);
      if (state.doubled) throw new AppError('لا يمكن طلب بطاقة بعد المضاعفة', 409);
      state.player.push(draw(state.deck));
      if (handValue(state.player) > 21) return finish(userId, state);
      await saveHand(userId, state);
      return state;
    });
    return response(userId, hand);
  }

  async function stand(userId) {
    const hand = await db.tx(async () => {
      const state = await readHand(userId, true);
      if (!state || state.status !== 'player') throw new AppError('لا توجد جولة جارية', 409);
      return finish(userId, state);
    });
    return response(userId, hand);
  }

  async function double(userId) {
    const hand = await db.tx(async () => {
      const state = await readHand(userId, true);
      if (!state || state.status !== 'player') throw new AppError('لا توجد جولة جارية', 409);
      if (state.doubled) throw new AppError('ضاعفت هذه الجولة من قبل', 409);
      if (state.player.length !== 2) throw new AppError('المضاعفة متاحة في أول بطاقتين فقط', 409);
      await wallet.move(userId, -state.stake, 'blackjack_bet', `blackjack:${Date.now()}:double`);
      state.doubled = true;
      state.player.push(draw(state.deck));
      if (handValue(state.player) > 21) return finish(userId, state);
      return finish(userId, state);
    });
    return response(userId, hand);
  }

  async function state(userId) {
    const hand = await readHand(userId);
    const user = await auth.userById(userId);
    return { hand: hand && hand.status === 'player' ? publicHand(hand) : null, balance: user.balance };
  }

  return { deal, hit, stand, double, state };
}
