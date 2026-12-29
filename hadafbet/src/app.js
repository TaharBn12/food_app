import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { bonusRules, config, rules, withdrawalRules } from './config.js';
import { AppError } from './errors.js';
import { createWallet } from './wallet.js';
import { createReferrals } from './referrals.js';
import { createAuth } from './auth.js';
import { createMatchStore } from './matches.js';
import { createBetting } from './betting.js';
import { createGames } from './games.js';
import { createSlots } from './games/slots.js';
import { createBlackjack } from './games/blackjack.js';
import { createPhaserSlots } from './games/phaser-slots.js';
import { createChickenRoad } from './games/chicken-road.js';
import { createMailer } from './mail.js';
import { createAccount } from './account.js';
import { createAdmin } from './admin.js';
import { createDeposits } from './deposits.js';
import { createWithdrawals } from './withdrawals.js';
import { createReceipts } from './receipts.js';
import { createDetails } from './shared/details.js';
import { createCatalog } from './shared/catalog.js';
import { createSite } from './site.js';
import { createCrashGame } from './crash.js';
import { createCasino } from './casino.js';
import { createHub88 } from './casino/hub88.js';

const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
// Rules the browser runs too live in src/ and are served under js/.
const SRC = fileURLToPath(new URL('./', import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.mp3': 'audio/mpeg', '.ttf': 'font/ttf', '.xml': 'application/xml',
};
const CSP = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://a.espncdn.com; media-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'";
const COOKIE = 'hb_session';

function createLimiter() {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits) if (entry.reset < now) hits.delete(key);
  }, 60_000).unref();
  return (key, max, windowMs) => {
    const now = Date.now();
    let entry = hits.get(key);
    if (!entry || entry.reset < now) hits.set(key, (entry = { count: 0, reset: now + windowMs }));
    if (++entry.count > max) throw new AppError('محاولات كثيرة. انتظر قليلًا ثم أعد المحاولة', 429);
  };
}

export function createApp(db, { mail = createMailer(config.mail), details = createDetails(), catalog, receipts = createReceipts(config.receipts) } = {}) {
  const clients = new Set();
  const send = (client, event, data) => client.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  const notifyUser = (userId) => { for (const c of clients) if (c.userId === userId) send(c, 'message', {}); };

  const wallet = createWallet(db);
  const referrals = createReferrals(db, wallet, mail);
  const auth = createAuth(db, wallet, referrals);
  const account = createAccount(db, referrals, mail);
  const admin = createAdmin(db, referrals, mail);
  const deposits = createDeposits(db, wallet, receipts);
  const withdrawals = createWithdrawals(db, wallet);
  const site = createSite(db, wallet);
  const broadcast = (event, data) => { for (const c of clients) send(c, event, data); };
  let betting;
  const matches = createMatchStore(db, {
    onChange: (changed) => { for (const c of clients) send(c, 'matches', changed); },
    onFinished: (match) => betting.settleMatch(match),
  });
  betting = createBetting(db, wallet, referrals, matches, (userId, data) => {
    for (const c of clients) if (c.userId === userId) send(c, 'settled', data);
  });
  const games = createGames(db, wallet, referrals);
  const slots = createSlots(db, wallet, auth);
  const blackjack = createBlackjack(db, wallet, auth);
  const phaserSlots = createPhaserSlots(db, wallet, auth, referrals);
  const chickenRoad = createChickenRoad(db, wallet, auth, referrals);
  let lists = catalog;
  /** Competitions are listed and read on demand from ESPN only. */
  const needCatalog = () => {
    if (config.provider !== 'espn') throw new AppError('قائمة البطولات غير متاحة مع هذا المصدر', 503);
    return (lists ??= createCatalog({ store: matches }));
  };
  const crash = createCrashGame(db, wallet, referrals, {
    emit: (state) => broadcast('crash', state),
    notify: (userId, data) => { for (const c of clients) if (c.userId === userId) send(c, 'crash-you', data); },
  });
  const hub88 = createHub88({
    baseUrl: process.env.HUB88_BASE_URL,
    operatorId: process.env.HUB88_OPERATOR_ID,
    privateKey: process.env.HUB88_PRIVATE_KEY,
    publicKey: process.env.HUB88_HUB_PUBLIC_KEY,
  });
  const casino = createCasino(db, wallet, auth, hub88);
  const limit = createLimiter();
  const app = { matches, provider: null };

  const clientIp = (req) => {
    const edge = config.clientIpHeader && req.headers[config.clientIpHeader];
    if (edge) return String(edge);
    const hops = config.trustProxyHops;
    const chain = String(req.headers['x-forwarded-for'] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    return (hops && chain.at(-hops)) || req.socket.remoteAddress || 'unknown';
  };
  // Browsers block third-party cookies, so a site on another origin sends a bearer token.
  const tokenOf = (req) =>
    /^Bearer ([\w-]+)$/.exec(req.headers.authorization ?? '')?.[1] ?? /(?:^|;\s*)hb_session=([^;]+)/.exec(req.headers.cookie ?? '')?.[1];
  const isRemote = (req) => config.allowedOrigins.includes(req.headers.origin);
  const signedIn = async (req, res, session) => {
    setCookie(res, session.token, session.maxAge);
    const user = await auth.userFor(session.token);
    await auth.record(user.id, req.headers['user-agent']);
    return { user, ...(isRemote(req) && { token: session.token }) };
  };
  // EventSource cannot send headers; a short-lived single-use ticket keeps the token out of URLs.
  const tickets = new Map();
  function issueTicket(userId) {
    const now = Date.now();
    for (const [key, entry] of tickets) if (entry.expires < now) tickets.delete(key);
    const ticket = randomBytes(24).toString('base64url');
    tickets.set(ticket, { userId, expires: now + 30_000 });
    return ticket;
  }
  function redeemTicket(ticket) {
    const entry = tickets.get(ticket);
    tickets.delete(ticket);
    return entry && entry.expires > Date.now() ? entry.userId : undefined;
  }
  const setCookie = (res, token, maxAge) => {
    const flags = config.cookieCrossSite ? 'SameSite=None; Partitioned; Secure' : `SameSite=Lax${config.cookieSecure ? '; Secure' : ''}`;
    res.setHeader('Set-Cookie', `${COOKIE}=${token}; Path=/; HttpOnly; Max-Age=${maxAge}; ${flags}`);
  };
  const json = (res, status, data) => {
    let body = JSON.stringify(data);
    const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
    // The list of every sport's matches is large.
    if (body.length > 20_000 && /\bgzip\b/.test(res.req.headers['accept-encoding'] ?? '')) {
      body = gzipSync(body);
      Object.assign(headers, { 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' });
    }
    res.writeHead(status, headers);
    res.end(body);
  };
  async function readBody(req, limit = 32_768) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > limit) throw new AppError('الطلب كبير جدًا', 413);
      chunks.push(chunk);
    }
    const raw = Buffer.concat(chunks);
    req.rawBody = raw;
    if (!size) return {};
    try {
      const body = JSON.parse(raw.toString('utf8'));
      if (body && typeof body === 'object' && !Array.isArray(body)) return body;
    } catch { /* handled below */ }
    throw new AppError('طلب غير صالح');
  }

  // Handlers receive { req, res, user, body, ip, param, query }. Third item: login required, or 'admin'. Fifth: POST body size limit.
  const routes = [
    ['GET', /^\/api\/state$/, false, ({ user }) => ({
      user: user ?? null,
      matches: matches.list(),
      now: Date.now(),
      provider: { name: app.provider?.name },
      mail: mail.enabled,
      site: site.get(),
      rules: { minStake: rules.minStake, maxStake: rules.maxStake, maxPayout: rules.maxPayout, welcomeBonus: rules.welcomeBonus, bonus: bonusRules, withdrawal: withdrawalRules },
    })],
    ['GET', /^\/api\/health$/, false, async () => {
      await db.get('SELECT 1 AS ok');
      return { ok: true, db: true, now: Date.now() };
    }],
    ['GET', /^\/api\/site$/, false, () => ({ site: site.get() })],
    ['POST', /^\/api\/stream-ticket$/, true, ({ user }) => ({ ticket: issueTicket(user.id) })],
    ['POST', /^\/api\/invite$/, false, async ({ body, ip }) => {
      limit(`invite|${ip}`, 60, 60_000);
      return { known: await referrals.trackClick(body.code, ip) };
    }],
    ['GET', /^\/api\/me$/, true, ({ user }) => ({ user })],
    ['GET', /^\/api\/leagues\/([a-z_]+)$/, false, async ({ param }) => ({ leagues: await needCatalog().leagues(param) })],
    ['GET', /^\/api\/leagues\/([a-z_]+\/[\w.-]+)$/, false, async ({ param, ip }) => {
      limit(`leagues|${ip}`, 60, 60_000);
      const { league, ids } = await needCatalog().matches(...param.split('/'));
      return { league, matches: ids.map((id) => matches.find(id)).filter(Boolean).map(matches.serialize) };
    }],
    ['GET', /^\/api\/matches\/([\w-]+)$/, false, async ({ param, ip }) => {
      const found = matches.find(param);
      // A match far ahead is only priced when asked for.
      if (found?.meta?.slug && found.status === 'upcoming' && !matches.isOpen(found) && config.provider === 'espn') {
        limit(`leagues|${ip}`, 60, 60_000);
        await needCatalog().matches(found.sport, found.meta.slug).catch(() => {});
      }
      if (app.provider?.enrich) await app.provider.enrich(param).catch(() => {});
      const match = matches.find(param);
      if (!match) throw new AppError('المباراة غير موجودة', 404);
      return { match: matches.serialize(match), history: await matches.history(param) };
    }],
    ['GET', /^\/api\/matches\/([\w-]+)\/details$/, false, ({ param, ip }) => {
      limit(`details|${ip}`, 60, 60_000);
      const match = matches.find(param);
      if (!match) throw new AppError('المباراة غير موجودة', 404);
      return details(match);
    }],
    ['POST', /^\/api\/register$/, false, async ({ req, body, ip, res }) => {
      limit(`register|${ip}`, 10, 3_600_000);
      const session = await auth.register(body, ip);
      if (mail.enabled) {
        const user = await auth.userFor(session.token);
        account.sendConfirmation(user).catch((error) => console.error('confirmation failed:', error.message)); // signup does not wait for it
      }
      return signedIn(req, res, session);
    }],
    ['POST', /^\/api\/login$/, false, async ({ req, body, ip, res }) => {
      limit(`login|${ip}`, 40, 600_000);
      limit(`login|${ip}|${String(body.identity).toLowerCase().slice(0, 254)}`, 8, 600_000);
      const session = await auth.login(body);
      return signedIn(req, res, session);
    }],
    ['POST', /^\/api\/logout$/, false, async ({ req, res }) => {
      await auth.logout(tokenOf(req));
      setCookie(res, '', 0);
      return { ok: true };
    }],
    ['POST', /^\/api\/password\/forgot$/, false, ({ body, ip }) => {
      limit(`forgot|${ip}`, 10, 3_600_000);
      const email = String(body.email ?? '').trim();
      limit(`forgot|${email.toLowerCase().slice(0, 254)}`, 4, 3_600_000);
      account.forgot(email);
      return { ok: true };
    }],
    ['POST', /^\/api\/password\/reset$/, false, async ({ req, res, body, ip }) => {
      limit(`reset|${ip}`, 20, 3_600_000);
      return signedIn(req, res, await auth.openSession(await account.reset(body.token, body.password)));
    }],
    ['POST', /^\/api\/password\/change$/, true, async ({ req, user, body }) => {
      limit(`password|${user.id}`, 10, 600_000);
      await account.changePassword(user.id, body, tokenOf(req));
      return { ok: true };
    }],
    ['POST', /^\/api\/email\/confirm$/, false, async ({ body, ip }) => {
      limit(`confirm|${ip}`, 30, 3_600_000);
      await account.confirm(body.token);
      return { ok: true };
    }],
    ['POST', /^\/api\/email\/resend$/, true, async ({ user }) => {
      limit(`mail|${user.id}`, 5, 3_600_000);
      await account.resend(user);
      return { ok: true };
    }],
    ['POST', /^\/api\/email\/change$/, true, async ({ user, body }) => {
      limit(`password|${user.id}`, 10, 600_000);
      limit(`mail|${user.id}`, 5, 3_600_000);
      await account.changeEmail(user, body);
      return { ok: true };
    }],
    ['GET', /^\/api\/admin\/overview$/, 'admin', () => admin.overview()],
    ['GET', /^\/api\/admin\/users$/, 'admin', ({ query }) =>
      admin.users((query.get('q') ?? '').trim().slice(0, 254), Math.min(10_000, Math.max(0, Math.trunc(Number(query.get('page'))) || 0)))],
    ['POST', /^\/api\/admin\/users\/(\d{1,15})$/, 'admin', async ({ param, body }) => {
      await admin.setBlocked(Number(param), body.blocked === true);
      return { ok: true };
    }],
    ['POST', /^\/api\/admin\/referrals\/(\d{1,15})$/, 'admin', async ({ param, body }) => {
      if (typeof body.approve !== 'boolean') throw new AppError('طلب غير صالح');
      await admin.review(Number(param), body.approve);
      return { ok: true };
    }],
    ['GET', /^\/api\/admin\/deposits$/, 'admin', async ({ query }) => ({ deposits: await deposits.all({
      status: query.get('status') ?? '', q: query.get('q') ?? '', oldest: query.get('sort') === 'oldest',
    }) })],
    ['GET', /^\/api\/admin\/withdrawals$/, 'admin', async ({ query }) => ({ withdrawals: await withdrawals.all({
      status: query.get('status') ?? '', q: query.get('q') ?? '', oldest: query.get('sort') === 'oldest',
    }) })],
    ['POST', /^\/api\/admin\/withdrawals\/(\d{1,15})$/, 'admin', async ({ param, body, user }) => {
      if (typeof body.approve !== 'boolean') throw new AppError('طلب غير صالح');
      const result = await withdrawals.review(Number(param), body.approve, body.note, user.username);
      notifyUser(result.userId);
      return { amount: result.amount };
    }],
    ['POST', /^\/api\/admin\/withdrawals\/(\d{1,15})\/pay$/, 'admin', async ({ param, user }) => {
      const result = await withdrawals.pay(Number(param), user.username);
      notifyUser(result.userId);
      return { amount: result.amount };
    }],
    ['GET', /^\/api\/admin\/deposits\/(\d{1,15})\/receipt$/, 'admin', async ({ param }) => ({ receipt: await deposits.receipt(Number(param)) })],
    ['POST', /^\/api\/admin\/deposits\/(\d{1,15})$/, 'admin', async ({ param, body, user }) => {
      if (typeof body.approve !== 'boolean') throw new AppError('طلب غير صالح');
      const result = await deposits.review(Number(param), body.approve, body.note, user.username);
      notifyUser(result.userId);
      return { points: result.points, bonus: result.bonus };
    }],
    ['GET', /^\/api\/messages$/, false, async ({ user }) => ({
      messages: await site.messages(), notices: user ? await site.notices(user.id) : [],
    })],
    ['POST', /^\/api\/messages\/read$/, true, async ({ user }) => { await site.markRead(user.id); return { ok: true }; }],
    ['GET', /^\/api\/support$/, true, async ({ user }) => ({ tickets: await site.tickets(user.id) })],
    ['POST', /^\/api\/support$/, true, async ({ user, body }) => {
      limit(`support|${user.id}`, 10, 3_600_000);
      await site.ask(user.id, body);
      return { ok: true };
    }],
    ['POST', /^\/api\/promo$/, true, ({ user, body }) => {
      limit(`promo|${user.id}`, 10, 600_000);
      return site.redeem(user.id, body.code);
    }],
    ['POST', /^\/api\/profile$/, true, async ({ user, body }) => { await auth.saveProfile(user.id, body); return { ok: true }; }],
    ['GET', /^\/api\/logins$/, true, async ({ user }) => ({ logins: await auth.logins(user.id) })],
    ['POST', /^\/api\/sessions\/end-others$/, true, async ({ req, user }) => { await auth.endOthers(user.id, tokenOf(req)); return { ok: true }; }],
    ['GET', /^\/api\/admin\/content$/, 'admin', async () => ({
      site: site.get(), messages: await site.messages(), tickets: await site.allTickets(), promos: await site.promos(),
    })],
    ['POST', /^\/api\/admin\/site$/, 'admin', async ({ body }) => {
      const next = await site.save(body);
      broadcast('site', next);
      return { site: next };
    }],
    ['POST', /^\/api\/admin\/messages$/, 'admin', async ({ body }) => {
      await site.postMessage(body);
      broadcast('message', {});
      return { ok: true };
    }],
    ['POST', /^\/api\/admin\/messages\/(\d{1,15})\/delete$/, 'admin', async ({ param }) => { await site.removeMessage(Number(param)); return { ok: true }; }],
    ['POST', /^\/api\/admin\/tickets\/(\d{1,15})$/, 'admin', async ({ param, body }) => {
      const { userId } = await site.reply(Number(param), body);
      notifyUser(userId);
      return { ok: true };
    }],
    ['POST', /^\/api\/admin\/promos$/, 'admin', async ({ body }) => { await site.createPromo(body); return { ok: true }; }],
    ['POST', /^\/api\/admin\/promos\/([A-Z0-9]{4,16})$/, 'admin', async ({ param, body }) => { await site.setPromo(param, body.active === true); return { ok: true }; }],
    ['GET', /^\/api\/admin\/chicken-road$/, 'admin', async () => ({ config: await chickenRoad.readConfig(), stats: await chickenRoad.stats() })],
    ['POST', /^\/api\/admin\/chicken-road\/config$/, 'admin', async ({ body }) => ({ config: await chickenRoad.saveConfig(body ?? {}) })],
    ['GET', /^\/api\/bets$/, true, async ({ user }) => ({ bets: await betting.forUser(user.id) })],
    ['POST', /^\/api\/bets$/, true, async ({ user, body }) => {
      limit(`bet|${user.id}`, 40, 60_000);
      if (!site.get().bettingOpen) throw new AppError('التوقعات متوقفة مؤقتًا من الإدارة', 409);
      return { ...(await betting.place(user.id, body)), user: await auth.userById(user.id) };
    }],
    ['GET', /^\/api\/wallet$/, true, async ({ user }) => ({ transactions: await wallet.history(user.id), withdrawals: await withdrawals.mine(user.id) })],
    ['GET', /^\/api\/deposits$/, true, async ({ user }) => ({ deposits: await deposits.mine(user.id) })],
    ['GET', /^\/api\/withdrawals$/, true, async ({ user }) => ({ withdrawals: await withdrawals.mine(user.id) })],
    ['POST', /^\/api\/withdrawals$/, true, async ({ user, body }) => {
      limit(`withdraw|${user.id}`, 10, 3_600_000);
      return withdrawals.create(user.id, body);
    }],
    ['POST', /^\/api\/deposits$/, true, async ({ user, body }) => {
      limit(`deposit|${user.id}`, 10, 3_600_000);
      return deposits.create(user.id, body);
    }, 7_500_000],
    ['GET', /^\/api\/crash$/, false, ({ user }) => ({ ...crash.state(), mine: user ? crash.mine(user.id) : [] })],
    ['POST', /^\/api\/crash\/(bet|cancel|cashout)$/, true, ({ user, body, param }) => {
      limit(`crash|${user.id}`, 120, 60_000);
      if (param === 'bet' && site.get().disabledGames.includes('rocket')) throw new AppError('هذه اللعبة متوقفة مؤقتًا', 409);
      return crash[param === 'cashout' ? 'cashOut' : param](user, body);
    }],
    ['POST', /^\/api\/games\/(\w+)$/, true, ({ user, body, param }) => {
      limit(`game|${user.id}`, 60, 60_000);
      if (site.get().disabledGames.includes(param)) throw new AppError('هذه اللعبة متوقفة مؤقتًا', 409);
      return games.play(user.id, param, body);
    }],
    ['POST', /^\/api\/slots\/spin$/, true, ({ user, body }) => {
      limit(`slots|${user.id}`, 60, 60_000);
      if (site.get().disabledGames.includes('slots')) throw new AppError('هذه اللعبة متوقفة مؤقتًا', 409);
      return slots.spin(user.id, body);
    }],
    ['GET', /^\/api\/slots\/stats$/, true, ({ user }) => slots.profile(user.id)],
    ['POST', /^\/api\/blackjack\/(deal|hit|stand|double)$/, true, ({ user, body, param }) => {
      limit(`blackjack|${user.id}`, 120, 60_000);
      if (site.get().disabledGames.includes('blackjack')) throw new AppError('هذه اللعبة متوقفة مؤقتًا', 409);
      return blackjack[param](user.id, body);
    }],
    ['GET', /^\/api\/blackjack\/state$/, true, ({ user }) => blackjack.state(user.id)],
    ['POST', /^\/api\/chicken-road\/(start|step|cashout)$/, true, ({ user, body, param }) => {
      limit(`chicken-road|${user.id}`, 120, 60_000);
      if (site.get().disabledGames.includes('chicken-road')) throw new AppError('هذه اللعبة متوقفة مؤقتًا', 409);
      return chickenRoad[param](user.id, body);
    }],
    ['GET', /^\/api\/chicken-road\/state$/, true, ({ user }) => chickenRoad.state(user.id)],
    ['GET', /^\/api\/chicken-road\/config$/, false, async () => ({ config: await chickenRoad.readConfig() })],
    ['POST', /^\/api\/casino-slots\/spin$/, true, ({ user, body }) => {
      limit(`casino-slots|${user.id}`, 60, 60_000);
      if (site.get().disabledGames.includes('phaser-slots')) throw new AppError('هذه اللعبة متوقفة مؤقتًا', 409);
      return phaserSlots.spin(user.id, body);
    }],
    ['GET', /^\/api\/casino\/games$/, false, async ({ query }) => {
      if (!hub88.configured) return { games: [], configured: false };
      const games = await casino.listGames({ product_code: query.get('product') || undefined });
      return { games: Array.isArray(games) ? games : (games.games || []), configured: true };
    }],
    ['POST', /^\/api\/casino\/launch$/, true, async ({ user, body }) => {
      if (!hub88.configured) throw new AppError('كازينو غير مُعد', 503);
      const result = await casino.launchGame(user, body);
      return { url: result.url };
    }],
    ['POST', /^\/api\/casino\/wallet\/user\/balance$/, false, async ({ req, body }) => {
      limit(`casino-cb|${clientIp(req)}`, 240, 60_000);
      if (!hub88.configured) throw new AppError('كازينو غير مُعد', 503);
      if (!hub88.verify(req.rawBody, req.headers['x-hub88-signature'])) throw new AppError('توقيع غير صالح', 403);
      return casino.balance(body);
    }],
    ['POST', /^\/api\/casino\/wallet\/transaction\/bet$/, false, async ({ req, body }) => {
      limit(`casino-cb|${clientIp(req)}`, 240, 60_000);
      if (!hub88.configured) throw new AppError('كازينو غير مُعد', 503);
      if (!hub88.verify(req.rawBody, req.headers['x-hub88-signature'])) throw new AppError('توقيع غير صالح', 403);
      return casino.bet(body);
    }],
    ['POST', /^\/api\/casino\/wallet\/transaction\/win$/, false, async ({ req, body }) => {
      limit(`casino-cb|${clientIp(req)}`, 240, 60_000);
      if (!hub88.configured) throw new AppError('كازينو غير مُعد', 503);
      if (!hub88.verify(req.rawBody, req.headers['x-hub88-signature'])) throw new AppError('توقيع غير صالح', 403);
      return casino.win(body);
    }],
    ['POST', /^\/api\/casino\/wallet\/transaction\/rollback$/, false, async ({ req, body }) => {
      limit(`casino-cb|${clientIp(req)}`, 240, 60_000);
      if (!hub88.configured) throw new AppError('كازينو غير مُعد', 503);
      if (!hub88.verify(req.rawBody, req.headers['x-hub88-signature'])) throw new AppError('توقيع غير صالح', 403);
      return casino.rollback(body);
    }],
    ['GET', /^\/api\/referrals$/, true, ({ user }) => referrals.dashboard(user.id)],
    ['POST', /^\/api\/referrals\/claim$/, true, ({ user }) => referrals.claim(user.id)],
    ['POST', /^\/api\/referrals\/code$/, true, async ({ user, body }) => ({ code: await referrals.customizeCode(user.id, body.code) })],
  ];

  async function api(req, res, path, query) {
    let methodMismatch = false;
    for (const [method, pattern, needsUser, handler, bodyLimit] of routes) {
      const match = pattern.exec(path);
      if (!match) continue;
      if (method !== req.method) { methodMismatch = true; continue; }
      // A custom header forces a CORS preflight, approved only for ALLOWED_ORIGINS: blocks CSRF.
      if (method === 'POST' && !path.startsWith('/api/casino/wallet/') && req.headers['x-requested-with'] !== 'hadafbet') throw new AppError('طلب غير صالح', 403);
      const user = await auth.userFor(tokenOf(req));
      if (needsUser && !user) throw new AppError('سجّل الدخول أولًا', 401);
      if (needsUser === 'admin' && !user.admin) throw new AppError('هذه الصفحة للإدارة فقط', 403);
      const body = method === 'POST' ? await readBody(req, bodyLimit) : null;
      return json(res, 200, await handler({ req, res, user, body, ip: clientIp(req), param: match[1], query }));
    }
    throw new AppError('غير موجود', methodMismatch ? 405 : 404);
  }

  async function stream(req, res, ticket) {
    const userId = ticket ? redeemTicket(ticket) : (await auth.userFor(tokenOf(req)))?.id;
    if (res.destroyed) return;
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' });
    res.write('retry: 3000\n\n');
    const client = { res, userId };
    clients.add(client);
    res.on('close', () => clients.delete(client));
  }
  setInterval(() => { for (const c of clients) c.res.write(': ping\n\n'); }, 25_000).unref();

  async function serveStatic(req, res, path) {
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new AppError('غير موجود', 405);
    let status = 200;
    let file = join(PUBLIC, normalize(path === '/' ? '/index.html' : extname(path) ? path : `${path}.html`));
    if (!file.startsWith(PUBLIC.endsWith(sep) ? PUBLIC : PUBLIC + sep)) throw new AppError('غير موجود', 404);
    const shared = /^\/js\/(errors\.js|shared\/[\w-]+\.js)$/.exec(path);
    if (shared) file = join(SRC, shared[1]);
    if (!(await stat(file).then((s) => s.isFile(), () => false))) {
      if (extname(path) && extname(path) !== '.html') throw new AppError('غير موجود', 404);
      status = 404;
      file = join(PUBLIC, '404.html');
    }
    const type = TYPES[extname(file)] ?? 'application/octet-stream';
    const body = await readFile(file);
    res.writeHead(status, {
      'Content-Type': type,
      'Cache-Control': file.endsWith('.woff2') ? 'public, max-age=31536000, immutable' : 'no-cache',
      'Content-Security-Policy': CSP,
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  }

  app.server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    if (!config.cookieCrossSite) res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    try {
      const url = new URL(req.url, 'http://x');
      const path = decodeURIComponent(url.pathname);
      if (path.startsWith('/api/')) {
        res.setHeader('Vary', 'Origin');
        if (isRemote(req)) {
          res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
          if (req.method === 'OPTIONS') {
            res.writeHead(204, {
              'Access-Control-Allow-Methods': 'GET, POST',
              'Access-Control-Allow-Headers': 'Content-Type, X-Requested-With, Authorization',
              'Access-Control-Max-Age': '7200',
            });
            return res.end();
          }
        }
      }
      if (path === '/api/stream' && req.method === 'GET') return await stream(req, res, url.searchParams.get('ticket'));
      if (path.startsWith('/api/')) return await api(req, res, path, url.searchParams);
      const invite = /^\/r\/([A-Za-z0-9]{4,12})$/.exec(path);
      if (invite) {
        const ip = clientIp(req);
        limit(`invite|${ip}`, 60, 60_000);
        const known = await referrals.trackClick(invite[1], ip);
        res.writeHead(302, { Location: known ? `/register.html?ref=${invite[1].toUpperCase()}` : '/register.html', 'Cache-Control': 'no-store' });
        return res.end();
      }
      await serveStatic(req, res, path);
    } catch (error) {
      if (res.headersSent) return res.destroy();
      if (error instanceof AppError) return json(res, error.status, { error: error.message, ...error.extra });
      if (error instanceof URIError) return json(res, 400, { error: 'طلب غير صالح' });
      console.error(error);
      json(res, 500, { error: 'حدث خطأ في الخادم. أعد المحاولة' });
    }
  });
  app.closeStreams = () => { for (const c of clients) c.res.end(); };
  return Object.assign(app, { site, wallet, referrals, auth, account, admin, deposits, withdrawals, mail, betting, games, crash, casino, hub88, slots, blackjack, phaserSlots, chickenRoad });
}
