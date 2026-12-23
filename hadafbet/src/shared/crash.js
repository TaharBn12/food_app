/**
 * The crash game: one round at a time, shared by everyone. Bets are taken, the
 * multiplier climbs, and whoever has not cashed out when it crashes loses.
 * Money is moved by the `bank` given to it, so the server and the browser-only
 * version run exactly the same round.
 */
import { AppError } from '../errors.js';
import { parseStake } from './bets.js';
import { rules } from './rules.js';

export const CRASH = { betting: 6000, pause: 3500, growth: 0.00008, cap: 1000, return: 0.97, slots: 2, history: 20 };

/** The multiplier `ms` after take-off, and the time at which it reaches `m`. */
export const multiplierAt = (ms) => Math.floor(Math.exp(CRASH.growth * Math.max(0, ms)) * 100 + 1e-6) / 100;
export const timeFor = (m) => Math.log(m) / CRASH.growth;

const hex = (bytes) => Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
export const sha256 = async (text) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
const newSeed = () => hex(crypto.getRandomValues(new Uint8Array(32)));

/** Fixed by the seed, whose hash is shown before anyone bets. P(crash >= m) = return / m. */
export async function crashPoint(seed) {
  const u = parseInt((await sha256(`${seed}:crash`)).slice(0, 13), 16) / 2 ** 52;
  return Math.min(CRASH.cap, Math.max(1, Math.floor((CRASH.return / (1 - u)) * 100) / 100));
}

const mask = (name) => (name.length < 4 ? `${name[0]}***` : `${name.slice(0, 2)}***${name.at(-1)}`);

/**
 * bank.open({ userId, round, slot, stake, auto }) takes the stake: { id, balance }
 * bank.cancel(bet) gives it back: balance
 * bank.close(bet, payout, outcome) pays a finished bet (payout 0 = lost): balance
 */
export function createCrash({ bank, emit = () => {}, notify = () => {}, point = crashPoint, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout, onError = console.error }) {
  let phase = 'idle';
  let round = Math.floor(now() / 1000);
  let seed, hash, crash, betsCloseAt, flewAt, timer;
  const bets = new Map(); // "userId:slot" -> bet
  const history = [];

  // Bets, cash-outs and phase changes run one at a time, in the order they arrived.
  let queue = Promise.resolve();
  const serial = (task) => {
    const result = queue.then(task);
    queue = result.catch(() => {});
    return result;
  };
  const later = (ms, task) => {
    clearTimer(timer);
    timer = setTimer(() => serial(task).catch(onError), Math.max(0, ms));
    timer?.unref?.();
  };

  const shown = (b) => ({ name: mask(b.name), stake: b.stake, cashed: b.cashed, payout: b.payout });
  function state() {
    const list = [...bets.values()].sort((a, b) => b.stake - a.stake);
    return {
      phase, round, hash, history,
      ...(phase === 'betting' && { startsIn: Math.max(0, betsCloseAt - now()) }),
      ...(phase === 'flying' && { elapsed: now() - flewAt }),
      ...(phase === 'crashed' && { crash, seed }),
      players: list.length,
      total: list.reduce((sum, b) => sum + b.stake, 0),
      bets: list.slice(0, 40).map(shown),
    };
  }
  const own = (b) => ({ slot: b.slot, stake: b.stake, auto: b.auto, cashed: b.cashed, payout: b.payout });
  const mine = (userId) => [...bets.values()].filter((b) => b.userId === userId).map(own);
  const changed = () => emit(state());

  async function cashed(bet, multiplier) {
    const payout = Math.min(rules.maxPayout, Math.floor(bet.stake * multiplier + 1e-6));
    Object.assign(bet, { cashed: multiplier, payout });
    try {
      const balance = await bank.close(bet, payout, { cashed: multiplier, round });
      notify(bet.userId, { round, bet: own(bet), balance });
      return balance;
    } catch (error) {
      Object.assign(bet, { cashed: null, payout: 0 });
      throw error;
    }
  }

  async function open() {
    round += 1;
    seed = newSeed();
    hash = await sha256(seed);
    crash = await point(seed);
    bets.clear();
    phase = 'betting';
    betsCloseAt = now() + CRASH.betting;
    changed();
    later(CRASH.betting, takeOff);
  }

  async function takeOff() {
    phase = 'flying';
    flewAt = now();
    changed();
    next();
  }

  const waiting = () => [...bets.values()].filter((b) => !b.cashed && b.auto);
  /** Sleeps until the next automatic cash-out or the crash, whichever is first. */
  function next() {
    const target = Math.min(crash, ...waiting().map((b) => b.auto));
    later(Math.max(1, Math.ceil(flewAt + timeFor(target) - now())), tick); // whole ms, or rounding would wake it just short
  }

  async function tick() {
    if (phase !== 'flying') return;
    const passed = now() - flewAt;
    const over = passed >= timeFor(crash);
    const reached = over ? crash : multiplierAt(passed + 1);
    const due = waiting().filter((b) => b.auto <= Math.min(reached, crash));
    for (const bet of due) await cashed(bet, bet.auto).catch(onError);
    if (!over) {
      if (due.length) changed();
      return next();
    }
    phase = 'crashed';
    for (const bet of [...bets.values()].filter((b) => !b.cashed)) {
      try {
        notify(bet.userId, { round, bet: own(bet), balance: await bank.close(bet, 0, { crash, round }) });
      } catch (error) {
        onError(error); // stays in the bank and is returned at the next start
      }
    }
    history.unshift({ round, crash, seed, hash });
    history.length = Math.min(history.length, CRASH.history);
    changed();
    later(CRASH.pause, open);
  }

  const slotOf = (value) => {
    const slot = Number(value);
    if (!Number.isInteger(slot) || slot < 0 || slot >= CRASH.slots) throw new AppError('طلب غير صالح');
    return slot;
  };

  function bet(user, input) {
    const slot = slotOf(input.slot);
    const stake = parseStake(input.stake);
    const auto = input.auto === null || input.auto === undefined || input.auto === '' ? null : Math.round(Number(input.auto) * 100) / 100;
    if (auto !== null && !(auto >= 1.01 && auto <= CRASH.cap)) throw new AppError(`السحب التلقائي بين 1.01 و ${CRASH.cap}`);
    return serial(async () => {
      if (phase !== 'betting') throw new AppError('انطلقت الجولة. انتظر التالية', 409);
      const key = `${user.id}:${slot}`;
      if (bets.has(key)) throw new AppError('سجّلت هذه الخانة في الجولة', 409);
      const entry = { userId: user.id, name: user.username, slot, stake, auto, cashed: null, payout: 0 };
      const { id, balance } = await bank.open({ userId: user.id, round, slot, stake, auto });
      bets.set(key, { ...entry, id });
      changed();
      return { balance, mine: mine(user.id) };
    });
  }

  function cancel(user, input) {
    const key = `${user.id}:${slotOf(input.slot)}`;
    return serial(async () => {
      if (phase !== 'betting') throw new AppError('انطلقت الجولة ولا يمكن الإلغاء', 409);
      const entry = bets.get(key);
      if (!entry) throw new AppError('لا يوجد ما يُلغى', 409);
      const balance = await bank.cancel(entry);
      bets.delete(key);
      changed();
      return { balance, mine: mine(user.id) };
    });
  }

  function cashOut(user, input) {
    const key = `${user.id}:${slotOf(input.slot)}`;
    const at = now(); // when the request arrived, not when its turn came
    const asked = round;
    return serial(async () => {
      const entry = bets.get(key);
      if (!entry || asked !== round) throw new AppError('لا يوجد ما يُسحب', 409);
      if (entry.cashed) return { balance: null, mine: mine(user.id) };
      if (phase !== 'flying' || at - flewAt >= timeFor(crash)) throw new AppError('انفجر قبل السحب', 409);
      const multiplier = Math.min(multiplierAt(at - flewAt), entry.auto ?? CRASH.cap, crash);
      const balance = await cashed(entry, multiplier);
      changed();
      return { balance, mine: mine(user.id) };
    });
  }

  return {
    state, mine, bet, cancel, cashOut,
    start: () => serial(open),
    stop() { clearTimer(timer); phase = 'idle'; },
    /** Resolves when everything started so far has finished (used by tests). */
    settled: () => queue,
  };
}
