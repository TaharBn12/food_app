import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';

let shared;
/** One in-memory database per test file, emptied before every case. */
async function freshDb() {
  shared ??= openDb('memory://');
  const db = await shared;
  await db.reset();
  return db;
}

export async function setup(options = {}) {
  const db = await freshDb();
  const app = createApp(db, options);
  let n = 0;
  const addUser = async (referralCode, ip = `10.0.0.${++n}`) => {
    const { token } = await app.auth.register({
      username: `user_${++n}`, email: `u${n}@test.dz`, password: 'password123', confirmPassword: 'password123',
      firstName: 'Test', lastName: 'Player', phone: '0550000000', city: 'Algiers', adult: true, referralCode,
    }, ip);
    const user = await app.auth.userFor(token);
    // Most tests start with money in the main balance; new accounts start at zero.
    await app.wallet.move(user.id, 10_000 * 100, 'welcome');
    return app.auth.userById(user.id);
  };
  const match = (id, over = {}) => ({
    id, sport: 'football', league: 'L', home: 'A', away: 'B', startsAt: Date.now() + 3_600_000, status: 'upcoming',
    homeScore: null, awayScore: null, markets: { h2h: { home: 2, draw: 3, away: 4 }, totals: { line: 2.5, over: 1.9, under: 1.9 } }, ...over,
  });
  const put = (...list) => app.matches.upsert('test', list);
  const finish = (id, homeScore, awayScore, status = 'finished') => put(match(id, { status, homeScore, awayScore, markets: {} }));
  const pick = (matchId, selection, odds, market = 'h2h', line = null) => ({ matchId, market, selection, odds, line });
  const bet = (user, stake, selections, extra = {}) =>
    app.betting.place(user.id, { stake, selections, mode: 'multi', requestId: `request-${++n}`, ...extra });
  const balance = async (user) => (await app.auth.userById(user.id)).balance / 100;
  return { db, app, addUser, match, put, finish, pick, bet, balance };
}
