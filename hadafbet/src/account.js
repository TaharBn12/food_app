import { randomBytes } from 'node:crypto';
import { AppError } from './errors.js';
import { checkPassword, hashPassword, sha, validEmail, validPassword } from './auth.js';

const HOUR = 3_600_000;
const LIFETIME = { verify: 72 * HOUR, reset: HOUR };

/** Email confirmation, password recovery and account settings. */
export function createAccount(db, referrals, mail) {
  async function issue(user, kind) {
    const token = randomBytes(32).toString('base64url');
    await db.run('DELETE FROM email_tokens WHERE expires_at < $1', Date.now());
    await db.run('INSERT INTO email_tokens (token_hash, user_id, kind, email, expires_at) VALUES ($1,$2,$3,$4,$5)',
      sha(token), user.id, kind, user.email, Date.now() + LIFETIME[kind]);
    return token;
  }
  // A link only works for the address it was sent to, so changing the email cancels it.
  const holder = (token, kind) => db.get(
    `SELECT u.id FROM email_tokens t JOIN users u ON u.id = t.user_id AND u.email = t.email
     WHERE t.token_hash = $1 AND t.kind = $2 AND t.expires_at > $3 AND u.blocked_at IS NULL`,
    sha(String(token ?? '')), kind, Date.now());
  const needMail = () => {
    if (!mail.enabled) throw new AppError('إرسال البريد غير مفعّل في الموقع بعد', 503);
  };

  // The secret sits after "#", which browsers never send to servers or in referrers.
  async function sendConfirmation(user) {
    return mail.send({
      to: user.email, subject: 'أكّد بريدك في هدف بت', label: 'تأكيد البريد',
      lines: [`مرحبًا ${user.username}،`, 'اضغط الزر لتأكيد بريدك. الرابط صالح 3 أيام.', 'إن لم تنشئ هذا الحساب فتجاهل الرسالة.'],
      path: `verify.html#${await issue(user, 'verify')}`,
    });
  }

  async function resend(user) {
    needMail();
    if (user.verified) throw new AppError('بريدك مؤكد من قبل');
    if (!(await sendConfirmation(user))) throw new AppError('تعذر إرسال الرسالة. أعد المحاولة لاحقًا', 502);
  }

  /** Repeating it is harmless: mail scanners often open links before the user does. */
  const confirm = (token) => db.tx(async () => {
    const user = await holder(token, 'verify');
    if (!user) throw new AppError('الرابط غير صالح أو انتهت مدته. اطلب رابطًا جديدًا من صفحة حسابي');
    await markVerified(user.id);
  });
  async function markVerified(userId) {
    await db.run('UPDATE users SET verified_at = COALESCE(verified_at, $1) WHERE id = $2', Date.now(), userId);
    await referrals.promote(userId);
  }

  /** Answers at once and the same way for every address, so it never reveals who has an account. */
  function forgot(email) {
    needMail();
    if (!validEmail(email)) throw new AppError('اكتب بريدًا إلكترونيًا صحيحًا', 400, { field: 'email' });
    sendReset(email).catch((error) => console.error('reset mail failed:', error.message));
  }
  async function sendReset(email) {
    const user = await db.get('SELECT id, username, email FROM users WHERE lower(email) = lower($1) AND blocked_at IS NULL', email);
    if (!user) return;
    await mail.send({
      to: user.email, subject: 'استعادة كلمة المرور في هدف بت', label: 'اختيار كلمة مرور جديدة',
      lines: [`مرحبًا ${user.username}،`, 'اضغط الزر لاختيار كلمة مرور جديدة. الرابط صالح ساعة واحدة ويعمل مرة واحدة.', 'إن لم تطلب ذلك فتجاهل الرسالة، وستبقى كلمة مرورك كما هي.'],
      path: `reset.html#${await issue(user, 'reset')}`,
    });
  }

  async function reset(token, password) {
    validPassword(password);
    const hash = await hashPassword(password);
    return db.tx(async () => {
      const user = await holder(token, 'reset');
      const used = user && (await db.get('DELETE FROM email_tokens WHERE token_hash = $1 RETURNING user_id', sha(token)));
      if (!used) throw new AppError('الرابط غير صالح أو انتهت مدته. اطلب رابطًا جديدًا');
      await db.run('UPDATE users SET password = $1 WHERE id = $2', hash, user.id);
      await db.run("DELETE FROM email_tokens WHERE user_id = $1 AND kind = 'reset'", user.id);
      await db.run('DELETE FROM sessions WHERE user_id = $1', user.id);
      await markVerified(user.id); // the link reached this inbox
      return user.id;
    });
  }

  async function requirePassword(userId, password, field) {
    const { password: stored } = await db.get('SELECT password FROM users WHERE id = $1', userId);
    if (!(await checkPassword(String(password ?? '').slice(0, 128), stored))) throw new AppError('كلمة المرور الحالية غير صحيحة', 400, { field });
  }

  async function changePassword(userId, body, sessionToken) {
    await requirePassword(userId, body.current, 'current');
    const password = validPassword(body.password);
    const hash = await hashPassword(password);
    await db.tx(async () => {
      await db.run('UPDATE users SET password = $1 WHERE id = $2', hash, userId);
      await db.run("DELETE FROM email_tokens WHERE user_id = $1 AND kind = 'reset'", userId);
      await db.run('DELETE FROM sessions WHERE user_id = $1 AND token_hash != $2', userId, sha(sessionToken));
    });
  }

  async function changeEmail(user, body) {
    const email = String(body.email ?? '').trim();
    if (!validEmail(email)) throw new AppError('اكتب بريدًا إلكترونيًا صحيحًا', 400, { field: 'email' });
    await requirePassword(user.id, body.emailPassword, 'emailPassword');
    if (email.toLowerCase() === user.email.toLowerCase()) throw new AppError('هذا هو بريدك الحالي', 400, { field: 'email' });
    await db.tx(async () => {
      if (await db.get('SELECT 1 FROM users WHERE lower(email) = lower($1)', email)) throw new AppError('هذا البريد مسجل من قبل', 400, { field: 'email' });
      await db.run('UPDATE users SET email = $1, verified_at = NULL WHERE id = $2', email, user.id);
      await db.run('DELETE FROM email_tokens WHERE user_id = $1', user.id);
    });
    if (mail.enabled) await sendConfirmation({ ...user, email });
  }

  return { sendConfirmation, resend, confirm, forgot, reset, changePassword, changeEmail };
}
