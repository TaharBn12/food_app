import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { AppError } from './errors.js';
import { config, rules } from './config.js';

const scrypt = promisify(scryptCb);
const SESSION_MS = 30 * 86_400_000;
// Tests set HADAFBET_FAST_HASH=1 so password hashing does not slow the suite.
const PARAMS = process.env.HADAFBET_FAST_HASH === '1'
  ? { N: 1024, r: 8, p: 1, maxmem: 8 * 1024 * 1024 }
  : { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
export const sha = (value) => createHash('sha256').update(value).digest('hex');
const PHONE = /^0[5-7]\d{8}$/;

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, 32, PARAMS);
  return `${salt.toString('hex')}:${key.toString('hex')}`;
}
export async function checkPassword(password, stored) {
  const [salt, key] = stored.split(':').map((part) => Buffer.from(part, 'hex'));
  return timingSafeEqual(await scrypt(password, salt, 32, PARAMS), key);
}
export const validEmail = (email) => typeof email === 'string' && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
export function validPassword(password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) throw new AppError('كلمة المرور 8 أحرف على الأقل', 400, { field: 'password' });
  return password;
}
// Verified against when the account does not exist, so both paths cost the same.
const decoy = hashPassword(randomBytes(16).toString('hex'));

export function createAuth(db, wallet, referrals) {
  const isAdmin = (username) => config.admins.includes(username.toLowerCase());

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
    const firstName = String(body.firstName ?? '').trim();
    const lastName = String(body.lastName ?? '').trim();
    const phone = String(body.phone ?? '').trim();
    const city = String(body.city ?? '').trim();
    const fail = (field, message) => { throw new AppError(message, 400, { field }); };

    if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) fail('username', 'اسم المستخدم من 3 إلى 20 حرفًا لاتينيًا أو رقمًا');
    if (!validEmail(email)) fail('email', 'اكتب بريدًا إلكترونيًا صحيحًا');
    validPassword(password);
    if (body.confirmPassword !== password) fail('confirmPassword', 'كلمتا المرور غير متطابقتين');
    if (firstName.length < 2 || firstName.length > 40) fail('firstName', 'اكتب الاسم');
    if (lastName.length < 2 || lastName.length > 40) fail('lastName', 'اكتب اللقب');
    if (!PHONE.test(phone)) fail('phone', 'رقم الهاتف 10 أرقام ويبدأ بـ 05 أو 06 أو 07');
    if (city.length < 2 || city.length > 40) fail('city', 'اكتب المدينة');
    if (body.adult !== true) fail('adult', 'يجب أن يكون عمرك 18 سنة أو أكثر');
    // An admin registers first and is named in the settings afterwards, so nobody can claim the name.
    if (isAdmin(username)) fail('username', 'اسم المستخدم محجوز');
    const referrer = code ? await referrals.byCode(code) : null;
    if (code && !referrer) fail('referralCode', 'رمز الدعوة غير موجود. صحّحه أو اترك الخانة فارغة');

    const hash = await hashPassword(password);
    const userId = await db.tx(async () => {
      if (await db.get('SELECT 1 FROM users WHERE lower(username) = lower($1)', username)) fail('username', 'اسم المستخدم محجوز');
      if (await db.get('SELECT 1 FROM users WHERE lower(email) = lower($1)', email)) fail('email', 'هذا البريد مسجل من قبل');
      const { id } = await db.get(
        'INSERT INTO users (username, email, password, first_name, last_name, phone, city, referral_code, signup_ip, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id',
        username, email, hash, firstName, lastName, phone, city, await referrals.newCode(), sha(ip), Date.now(),
      );
      if (rules.welcomeBonus) await wallet.move(id, rules.welcomeBonus, 'welcome');
      if (referrer) await referrals.attach(id, referrer.id, sha(ip));
      return id;
    });
    return openSession(userId);
  }

  async function login(body) {
    const identity = String(body.identity ?? '').trim();
    const user = await db.get('SELECT id, password, blocked_at FROM users WHERE lower(username) = lower($1) OR lower(email) = lower($1)', identity);
    const ok = await checkPassword(String(body.password ?? '').slice(0, 128), user?.password ?? (await decoy));
    if (!user || !ok) throw new AppError('اسم المستخدم أو كلمة المرور غير صحيحة', 401);
    if (user.blocked_at) throw new AppError('هذا الحساب موقوف. تواصل مع إدارة الموقع', 403);
    return openSession(user.id);
  }

  const PUBLIC_FIELDS = 'u.id, u.username, u.email, u.balance, u.bonus_balance AS "bonusBalance", u.slot_free_spins AS "slotFreeSpins", u.phone, u.referral_code AS "referralCode", u.verified_at IS NOT NULL AS verified, u.created_at AS "createdAt", '
    + 'u.first_name AS "firstName", u.last_name AS "lastName", u.city, '
    + '(SELECT COUNT(*) FROM messages m WHERE m.id > u.read_message) + '
    + '(SELECT COUNT(*) FROM notifications n WHERE n.user_id = u.id AND n.read_at IS NULL) AS unread';
  const present = (user) => user && { ...user, admin: isAdmin(user.username) };
  const userById = async (id) => present(await db.get(`SELECT ${PUBLIC_FIELDS} FROM users u WHERE u.id = $1`, id));
  const userFor = async (token) =>
    token
      ? present(await db.get(
          `SELECT ${PUBLIC_FIELDS} FROM sessions s JOIN users u ON u.id = s.user_id
           WHERE s.token_hash = $1 AND s.expires_at > $2 AND u.blocked_at IS NULL`, sha(token), Date.now()))
      : undefined;

  const logout = (token) => token && db.run('DELETE FROM sessions WHERE token_hash = $1', sha(token));

  /** Sign-in history: the browser and the time only; the newest 20 are kept. */
  async function record(userId, agent) {
    await db.run('INSERT INTO logins (user_id, agent, at) VALUES ($1,$2,$3)', userId, String(agent ?? '').slice(0, 300), Date.now());
    await db.run('DELETE FROM logins WHERE user_id = $1 AND id NOT IN (SELECT id FROM logins WHERE user_id = $1 ORDER BY id DESC LIMIT 20)', userId);
  }
  const logins = (userId) => db.all('SELECT agent, at FROM logins WHERE user_id = $1 ORDER BY id DESC', userId);
  const endOthers = (userId, token) => db.run('DELETE FROM sessions WHERE user_id = $1 AND token_hash != $2', userId, sha(token));

  async function saveProfile(userId, body) {
    const clean = (value) => String(value ?? '').trim().slice(0, 40);
    const firstName = clean(body.firstName);
    const lastName = clean(body.lastName);
    const city = clean(body.city);
    const phone = clean(body.phone);
    if (phone && !PHONE.test(phone)) throw new AppError('رقم الهاتف 10 أرقام ويبدأ بـ 05 أو 06 أو 07', 400, { field: 'phone' });
    await db.run('UPDATE users SET first_name = $1, last_name = $2, city = $3, phone = $4 WHERE id = $5', firstName, lastName, city, phone, userId);
  }

  return { register, login, openSession, logout, userFor, userById, record, logins, endOthers, saveProfile };
}
