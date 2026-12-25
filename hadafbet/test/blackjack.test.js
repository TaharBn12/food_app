import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';

const card = (r, s = '♠') => ({ r, s });

async function seedHand(db, userId, state) {
  await db.run(
    'INSERT INTO blackjack_hands (user_id, state, updated_at) VALUES ($1,$2,$3)',
    userId, JSON.stringify(state), Date.now(),
  );
}

test('blackjack stand: win pays double and records the round', async () => {
  const { app, db, addUser } = await setup();
  const user = await addUser();
  const start = user.balance;
  const stake = 1000; // 10 DZD
  await db.tx(() => app.wallet.move(user.id, -stake, 'blackjack_bet'));
  await seedHand(db, user.id, {
    stake, deck: [], player: [card('10'), card('9')], dealer: [card('10'), card('7')],
    doubled: false, status: 'player', playerBlackjack: false, dealerBlackjack: false,
  });
  const res = await app.blackjack.stand(user.id);
  assert.equal(res.hand.result, 'win');
  assert.equal(res.hand.payout, stake * 2);
  assert.equal(res.balance, start + stake);
  const round = await db.get('SELECT stake, payout FROM game_rounds WHERE user_id = $1 AND game = $2', user.id, 'blackjack');
  assert.equal(Number(round.stake), stake);
  assert.equal(Number(round.payout), stake * 2);
  const left = await db.get('SELECT 1 FROM blackjack_hands WHERE user_id = $1', user.id);
  assert.equal(left, undefined);
});

test('blackjack push returns the stake', async () => {
  const { app, db, addUser } = await setup();
  const user = await addUser();
  const start = user.balance;
  const stake = 1000;
  await db.tx(() => app.wallet.move(user.id, -stake, 'blackjack_bet'));
  await seedHand(db, user.id, {
    stake, deck: [], player: [card('10'), card('10')], dealer: [card('9'), card('A')],
    doubled: false, status: 'player', playerBlackjack: false, dealerBlackjack: false,
  });
  const res = await app.blackjack.stand(user.id);
  assert.equal(res.hand.result, 'push');
  assert.equal(res.balance, start);
});

test('blackjack hit busts and keeps the stake', async () => {
  const { app, db, addUser } = await setup();
  const user = await addUser();
  const start = user.balance;
  const stake = 1000;
  await db.tx(() => app.wallet.move(user.id, -stake, 'blackjack_bet'));
  await seedHand(db, user.id, {
    stake, deck: [card('6')], player: [card('10'), card('9')], dealer: [card('10'), card('7')],
    doubled: false, status: 'player', playerBlackjack: false, dealerBlackjack: false,
  });
  const res = await app.blackjack.hit(user.id);
  assert.equal(res.hand.result, 'lose');
  assert.equal(res.hand.playerTotal, 25);
  assert.equal(res.balance, start - stake);
});

test('blackjack double takes a second stake and draws once', async () => {
  const { app, db, addUser } = await setup();
  const user = await addUser();
  const start = user.balance;
  const stake = 1000;
  await db.tx(() => app.wallet.move(user.id, -stake, 'blackjack_bet'));
  // pop() takes the last card first: 10 to the player, 2 to the dealer.
  await seedHand(db, user.id, {
    stake, deck: [card('2'), card('10')], player: [card('5'), card('6')], dealer: [card('10'), card('6')],
    doubled: false, status: 'player', playerBlackjack: false, dealerBlackjack: false,
  });
  const res = await app.blackjack.double(user.id);
  assert.equal(res.hand.doubled, true);
  assert.equal(res.hand.totalBet, stake * 2);
  assert.equal(res.hand.result, 'win');
  assert.equal(res.balance, start + stake * 2);
});

test('blackjack deal takes the stake and saves an active hand', async () => {
  const { app, addUser } = await setup();
  const user = await addUser();
  const start = user.balance;
  let res = await app.blackjack.deal(user.id, { stake: 10 });
  // A natural settles at once; keep going until we see a normal starting hand.
  for (let i = 0; i < 20 && res.hand.status === 'done'; i++) res = await app.blackjack.deal(user.id, { stake: 10 });
  assert.equal(res.hand.status, 'player');
  assert.equal(res.hand.player.length, 2);
  assert.equal(res.hand.dealer.length, 1);
  assert.equal(res.hand.dealerHidden, true);
  const saved = await app.blackjack.state(user.id);
  assert.equal(saved.hand.status, 'player');
  await assert.rejects(() => app.blackjack.deal(user.id, { stake: 10 }), /جولة جارية/);
});

test('blackjack rejects a stake below the minimum', async () => {
  const { app, addUser } = await setup();
  const user = await addUser();
  await assert.rejects(() => app.blackjack.deal(user.id, { stake: 5 }), /أقل مبلغ|الحد الأدنى/);
});
