import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { AppError } from './errors.js';
import { rules } from './config.js';

const scrypt = promisify(scryptCb);
const SESSION_MS = 30 * 86_400_000;
const PARAMS = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const sha = (value) => createHash('sha256').update(value).digest('hex');

async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, 32, PARAMS);
  return `${salt.toString('hex')}:${key.toString('hex')}`;
}
async function checkPassword(password, stored) {
  const [salt, key] = stored.split(':').map((part) => Buffer.from(part, 'hex'));
  return timingSafeEqual(await scrypt(password, salt, 32, PARAMS), key);
}
// Verified against when the account does not exist, so both paths cost the same.
const decoy = hashPassword(randomBytes(16).toString('hex'));

export function createAuth(db, wallet, referrals) {
  async function openSession(userId) {
    const token = randomBytes(32).toString('base64url');
    await db.run('DELETE FROM sessions WHERE expires_at < $1', Date.now());
    await db.run('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1,$2,$3)', sha(token), userId, Date.now() + SESSION_MS);
    return { token, maxAge: SESSION_MS / 1000 };
  }

  async function register(body, ip) {
    const username = String(body.username ?? '').trim();
    const email = String(body.email ?? '').trim();
    const password = String(body.password ?? '');
    const code = String(body.referralCode ?? '').trim();
    const fail = (field, message) => { throw new AppError(message, 400, { field }); };

    if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) fail('username', 'اسم المستخدم من 3 إلى 20 حرفًا لاتينيًا أو رقمًا');
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('email', 'اكتب بريدًا إلكترونيًا صحيحًا');
    if (password.length < 8 || password.length > 128) fail('password', 'كلمة المرور 8 أحرف على الأقل');
    if (body.adult !== true) fail('adult', 'يجب أن يكون عمرك 18 سنة أو أكثر');
    const referrer = code ? await referrals.byCode(code) : null;
    if (code && !referrer) fail('referralCode', 'رمز الدعوة غير موجود. صحّحه أو اترك الخانة فارغة');

    const hash = await hashPassword(password);
    const userId = await db.tx(async () => {
      if (await db.get('SELECT 1 FROM users WHERE lower(username) = lower($1)', username)) fail('username', 'اسم المستخدم محجوز');
      if (await db.get('SELECT 1 FROM users WHERE lower(email) = lower($1)', email)) fail('email', 'هذا البريد مسجل من قبل');
      const { id } = await db.get(
        'INSERT INTO users (username, email, password, referral_code, signup_ip, created_at) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
        username, email, hash, await referrals.newCode(), sha(ip), Date.now(),
      );
      await wallet.move(id, rules.welcomeBonus, 'welcome');
      if (referrer) await referrals.attach(id, referrer.id, sha(ip));
      return id;
    });
    return openSession(userId);
  }

  async function login(body) {
    const identity = String(body.identity ?? '').trim();
    const user = await db.get('SELECT id, password FROM users WHERE lower(username) = lower($1) OR lower(email) = lower($1)', identity);
    const ok = await checkPassword(String(body.password ?? '').slice(0, 128), user?.password ?? (await decoy));
    if (!user || !ok) throw new AppError('اسم المستخدم أو كلمة المرور غير صحيحة', 401);
    return openSession(user.id);
  }

  const PUBLIC_FIELDS = 'u.id, u.username, u.email, u.balance, u.referral_code AS "referralCode"';
  const userById = (id) => db.get(`SELECT ${PUBLIC_FIELDS} FROM users u WHERE u.id = $1`, id);
  const userFor = (token) =>
    token
      ? db.get(
          `SELECT ${PUBLIC_FIELDS} FROM sessions s JOIN users u ON u.id = s.user_id
           WHERE s.token_hash = $1 AND s.expires_at > $2`, sha(token), Date.now())
      : undefined;

  const logout = (token) => token && db.run('DELETE FROM sessions WHERE token_hash = $1', sha(token));

  return { register, login, logout, userFor, userById };
}
