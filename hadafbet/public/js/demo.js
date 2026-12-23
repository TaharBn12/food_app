/**
 * Stands in for the server on a static host. Matches are simulated and accounts
 * are kept in this browser only. Uses the server's own betting and game rules.
 * The imports below are copied next to this file by scripts/build-pages.js.
 */
import { createSimulator } from './simulator.js';
import { AppError } from './errors.js';
import { combinedOdds, gradeSelection, parseStake, settlement } from './shared/bets.js';
import { games } from './shared/games.js';
import { referralRules, rules } from './shared/rules.js';

const FEED = 'hb_demo_feed';
const ACCOUNTS = 'hb_demo_accounts';
const STALE = 6 * 3_600_000;

const read = (key) => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable */ } };

/* ---------- accounts ---------- */
let memory = { users: [], session: null, bets: [], transactions: [], nextId: 1 }; // used when storage is blocked
const load = () => read(ACCOUNTS) ?? memory;
/** Read, change and save in one synchronous step. An exception saves nothing. */
function update(change) {
  const db = structuredClone(load());
  const result = change(db);
  memory = db;
  write(ACCOUNTS, db);
  return result;
}
const me = (db) => db.users.find((u) => u.id === db.session);
const publicUser = (u) => (u ? { id: u.id, username: u.username, email: u.email, balance: u.balance, referralCode: u.code } : null);
function need(db) {
  const user = me(db);
  if (!user) throw new AppError('سجّل الدخول أولًا', 401);
  return user;
}
function move(db, user, amount, type) {
  if (user.balance + amount < 0) throw new AppError('رصيدك من النقاط غير كافٍ', 402);
  user.balance += amount;
  db.transactions.unshift({ id: db.nextId++, user: user.id, type, amount, balance_after: user.balance, created_at: Date.now() });
  db.transactions.length = Math.min(db.transactions.length, 200);
}

const randomInt = (n) => {
  const limit = Math.floor(2 ** 32 / n) * n;
  for (;;) {
    const [x] = crypto.getRandomValues(new Uint32Array(1));
    if (x < limit) return x % n;
  }
};
const newCode = () => Array.from({ length: 7 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[randomInt(31)]).join('');
const hex = (bytes) => Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
async function hash(password, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 200_000 }, key, 256));
}

async function register({ username = '', email = '', password = '', referralCode = '', adult }) {
  username = username.trim();
  email = email.trim();
  const fail = (field, message) => { throw new AppError(message, 400, { field }); };
  const same = (a, b) => a.toLowerCase() === b.toLowerCase();
  if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) fail('username', 'اسم المستخدم من 3 إلى 20 حرفًا لاتينيًا أو رقمًا');
  if (load().users.some((u) => same(u.username, username))) fail('username', 'اسم المستخدم محجوز');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('email', 'اكتب بريدًا إلكترونيًا صحيحًا');
  if (load().users.some((u) => same(u.email, email))) fail('email', 'هذا البريد مسجل من قبل');
  if (password.length < 8) fail('password', 'كلمة المرور 8 أحرف على الأقل');
  if (adult !== true) fail('adult', 'يجب أن يكون عمرك 18 سنة أو أكثر');
  const salt = newCode() + newCode();
  const secret = await hash(password, salt);
  return update((db) => {
    const user = { id: db.nextId++, username, email, salt, secret, balance: 0, code: newCode(), refilledAt: 0 };
    db.users.push(user);
    db.session = user.id;
    move(db, user, rules.welcomeBonus, 'welcome');
    if (/^[A-Za-z0-9]{4,12}$/.test(referralCode.trim())) move(db, user, referralRules.inviteeBonus, 'invitee_bonus');
    return { user: publicUser(user) };
  });
}

async function login({ identity = '', password = '' }) {
  const name = identity.trim().toLowerCase();
  const user = load().users.find((u) => u.username.toLowerCase() === name || u.email.toLowerCase() === name);
  if (!user || (await hash(password, user.salt)) !== user.secret) {
    throw new AppError('البيانات غير صحيحة. في النسخة التجريبية يعمل الحساب في المتصفح الذي أنشأته فيه فقط', 401);
  }
  update((db) => { db.session = user.id; });
  return { user: publicUser(user) };
}

function placeBet({ stake: amount, mode, selections = [], acceptChanges, requestId }) {
  const stake = parseStake(amount);
  return update((db) => {
    const user = need(db);
    if (db.bets.some((b) => b.request === requestId)) return { user: publicUser(user) };
    if (!selections.length || selections.length > rules.maxSelections) throw new AppError('قسيمة غير صالحة');
    const picks = selections.map((s) => {
      const m = rows.get(s.matchId);
      const group = m && isOpen(m) ? m.markets[s.market] : null;
      const odds = group?.[s.selection];
      if (!odds) throw new AppError(m ? `التوقع مغلق حاليًا على ${m.home} - ${m.away}` : 'إحدى المباريات لم تعد متاحة', 409);
      if (!acceptChanges && (odds !== s.odds || (group.line ?? null) !== (s.line ?? null))) throw new AppError('تغيرت الأسعار. راجع القسيمة ثم أكّد مرة أخرى', 409);
      return {
        match_id: m.id, market: s.market, selection: s.selection, odds, result: 'open', home: m.home, away: m.away, sport: m.sport,
        home_score: null, away_score: null, line: s.market === 'h2h' ? ('draw' in group ? 3 : 2) : (group.line ?? null),
      };
    });
    for (const group of mode === 'multi' ? [picks] : picks.map((p) => [p])) {
      move(db, user, -stake, 'bet');
      db.bets.unshift({ id: db.nextId++, user: user.id, request: requestId, stake, odds: combinedOdds(group), status: 'open', payout: 0, created_at: Date.now(), selections: group });
    }
    // Forget the oldest settled bets, never an open one.
    db.bets = db.bets.filter((b, i) => b.status === 'open' || i < 100);
    return { user: publicUser(user) };
  });
}

/** Grades open selections on ended matches; those whose match is gone are refunded. */
function settle() {
  const ended = (s) => s.result === 'open' && (!rows.has(s.match_id) || rows.get(s.match_id).status === 'finished');
  if (!load().bets.some((b) => b.status === 'open' && b.selections.some(ended))) return;
  const news = update((db) => db.bets.filter((b) => b.status === 'open' && b.selections.some(ended)).flatMap((bet) => {
    for (const s of bet.selections.filter(ended)) {
      const m = rows.get(s.match_id);
      s.result = m ? gradeSelection(s, m.homeScore, m.awayScore) : 'void';
      if (m) Object.assign(s, { home_score: m.homeScore, away_score: m.awayScore });
    }
    const outcome = settlement(bet, bet.selections);
    if (!outcome) return [];
    Object.assign(bet, outcome);
    if (outcome.payout) move(db, db.users.find((u) => u.id === bet.user), outcome.payout, outcome.status === 'void' ? 'bet_void' : 'bet_win');
    return [{ user: bet.user, betId: bet.id, ...outcome }];
  }));
  for (const item of news) emit('settled', item);
}

function playGame(name, body) {
  if (!Object.hasOwn(games, name)) throw new AppError('اللعبة غير موجودة', 404);
  const stake = parseStake(body.stake);
  return update((db) => {
    const user = need(db);
    const { multiplier, outcome } = games[name](body, randomInt);
    const payout = Math.floor(stake * multiplier + 1e-6);
    move(db, user, -stake, 'game');
    if (payout) move(db, user, payout, 'game_win');
    return { outcome, payout, balance: user.balance };
  });
}

function refill() {
  return update((db) => {
    const user = need(db);
    if (user.balance >= rules.refillBelow) throw new AppError('التعبئة المجانية متاحة عندما ينزل رصيدك تحت 100 نقطة');
    if (Date.now() - user.refilledAt < 86_400_000) throw new AppError('استعملت التعبئة المجانية خلال آخر 24 ساعة');
    user.refilledAt = Date.now();
    move(db, user, rules.refillTo - user.balance, 'refill');
    return { balance: user.balance };
  });
}

/** Friends sign up in their own browsers, so nothing can be counted without a server. */
function referrals(db) {
  const user = need(db);
  const R = referralRules;
  return {
    code: user.code, canCustomize: false, clicks: 0, signups: 0, qualified: 0, total: 0, available: 0,
    tier: R.tiers[0], next: R.tiers[1], tiers: R.tiers, members: [], recent: [], leaders: [],
    levels: [R.tiers[0].rate, R.level2, R.level3].map((rate, i) => ({ level: i + 1, rate, members: 0, earned: 0 })),
    rules: R,
  };
}

/* ---------- matches ---------- */
const rows = new Map();
let history = {};
const listeners = new Map();
const channel = 'BroadcastChannel' in window ? new BroadcastChannel('hb_demo') : null;

const isOpen = (m, now = Date.now()) => m.status === 'live' || (m.status === 'upcoming' && m.startsAt > now);
const serialize = ({ meta, oddsAt, ...m }) => ({ ...structuredClone(m), open: isOpen(m) });

function deliver(type, data) {
  if (type === 'settled' && data.user !== load().session) return;
  listeners.get(type)?.({ data: JSON.stringify(data) });
}
function emit(type, data) {
  deliver(type, data);
  channel?.postMessage({ type, data });
}

const feed = {
  active: () => [...rows.values()].filter((m) => m.status !== 'finished').map((m) => ({ ...m, meta: JSON.stringify(m.meta) })),
  serialize,
  upsert(_, list, now) {
    for (const m of list) {
      const row = structuredClone(m);
      if (row.status === 'finished') row.finishedAt ??= now;
      rows.set(row.id, row);
      const h2h = row.markets.h2h;
      if (!h2h) continue;
      const point = [now, h2h.home ?? null, h2h.draw ?? null, h2h.away ?? null];
      const log = (history[row.id] ??= []);
      if (String(log.at(-1)?.slice(1)) !== String(point.slice(1))) log.push(point);
      if (log.length > 60) log.shift();
    }
    const done = [...rows.values()].filter((m) => m.status === 'finished').sort((a, b) => b.finishedAt - a.finishedAt);
    settle(); // before old results are dropped
    for (const m of done.slice(60)) rows.delete(m.id);
    history = Object.fromEntries(Object.entries(history).filter(([id]) => rows.has(id)));
    write(FEED, { at: now, rows: [...rows.values()], history });
    emit('matches', list.filter((m) => rows.has(m.id)).map((m) => serialize(rows.get(m.id))));
  },
};

function restore() {
  const saved = read(FEED);
  if (!saved || Date.now() - saved.at > STALE) return;
  rows.clear();
  for (const m of saved.rows) rows.set(m.id, m);
  history = saved.history;
}

let leading = false;
function lead() {
  if (leading) return new Promise(() => {});
  leading = true;
  restore();
  createSimulator({ secondsPerMinute: 4, store: feed }).start();
  return new Promise(() => {}); // hold the lock until the page closes
}
channel?.addEventListener('message', ({ data: { type, data } }) => {
  if (leading) return;
  if (type === 'matches') for (const m of data) rows.set(m.id, m);
  deliver(type, data);
});

// One tab runs the matches and the others follow it; when it closes, the next takes over.
restore();
if (navigator.locks && rows.size) navigator.locks.request('hb_demo', lead);
else if (navigator.locks) {
  await new Promise((ready) => {
    navigator.locks.request('hb_demo', () => { const held = lead(); ready(); return held; });
    setTimeout(() => { lead(); ready(); }, 2000); // storage is blocked and another tab leads
  });
} else lead();

/* ---------- the server's API ---------- */
export const stream = { addEventListener: (type, fn) => listeners.set(type, fn), close: () => listeners.clear() };

const historyOf = (id) => ((leading ? history : read(FEED)?.history)?.[id] ?? []).map(([at, home, draw, away]) => ({ at, home, draw, away }));

async function handle(path, body) {
  const [head, tail] = path.split('/');
  const post = body !== undefined;
  if (path === 'state') return { user: publicUser(me(load())), matches: [...rows.values()].map(serialize), provider: { simulated: true }, rules };
  if (path === 'me') return { user: publicUser(need(load())) };
  if (head === 'matches') {
    if (!rows.has(tail)) throw new AppError('المباراة غير موجودة', 404);
    return { match: serialize(rows.get(tail)), history: historyOf(tail) };
  }
  if (path === 'register') return register(body);
  if (path === 'login') return login(body);
  if (path === 'logout') return update((db) => { db.session = null; return {}; });
  if (path === 'bets') return post ? placeBet(body) : { bets: load().bets.filter((b) => b.user === need(load()).id) };
  if (path === 'wallet') return { transactions: load().transactions.filter((t) => t.user === need(load()).id).slice(0, 50) };
  if (path === 'wallet/refill') return refill();
  if (head === 'games') return playGame(tail, body);
  if (path === 'referrals') return referrals(load());
  throw new AppError('هذه الميزة تُفتح عند تشغيل الخادم', 503);
}

export async function api(path, body) {
  try {
    return await handle(path, body);
  } catch (error) {
    // Same shape as a failed request to the real server.
    throw Object.assign(new Error(error.message), { status: error.status ?? 500, data: error.extra ?? {} });
  }
}
