import { AppError } from './errors.js';
import { POINT } from './config.js';
import { cleanSite } from './shared/site.js';

const DAY = 86_400_000;
/** A gift stays small next to the welcome bonus. */
const MAX_GIFT = 5_000;

const need = (value, max, field, message) => {
  const out = String(value ?? '').trim();
  if (!out || out.length > max) throw new AppError(message, 400, { field });
  return out;
};

/** Content the admin manages: settings, messages to everyone, support questions and gift codes. */
export function createSite(db, wallet) {
  let current = cleanSite();

  async function load() {
    const row = await db.get("SELECT value FROM settings WHERE key = 'site'");
    current = cleanSite(row?.value);
  }
  const get = () => current;
  async function save(patch) {
    const next = cleanSite({ ...current, ...patch });
    await db.run("INSERT INTO settings (key, value) VALUES ('site', $1) ON CONFLICT (key) DO UPDATE SET value = excluded.value", JSON.stringify(next));
    current = next;
    return next;
  }

  const messages = () => db.all('SELECT id, title, body, link, created_at FROM messages ORDER BY id DESC LIMIT 50');
  const notices = (userId) => db.all(
    'SELECT id, title, body, link, created_at FROM notifications WHERE user_id = $1 ORDER BY id DESC LIMIT 50', userId);
  const notify = (userId, title, body, link = null) => db.run(
    'INSERT INTO notifications (user_id, title, body, link, created_at) VALUES ($1,$2,$3,$4,$5)',
    userId, title, body, link, Date.now());
  async function postMessage(body) {
    const title = need(body.title, 80, 'title', 'اكتب عنوانًا لا يتجاوز 80 حرفًا');
    const text = need(body.body, 1000, 'body', 'اكتب نص الرسالة');
    const link = String(body.link ?? '').trim();
    // Only pages of this site, so a message cannot send people elsewhere.
    if (link && !/^[a-z]+\.html(\?[\w=&-]*)?$/.test(link)) throw new AppError('الرابط صفحة من الموقع، مثل promo.html', 400, { field: 'link' });
    await db.run('INSERT INTO messages (title, body, link, created_at) VALUES ($1,$2,$3,$4)', title, text, link || null, Date.now());
  }
  const removeMessage = (id) => db.run('DELETE FROM messages WHERE id = $1', id);
  const markRead = (userId) => db.tx(async () => {
    await db.run('UPDATE users SET read_message = (SELECT COALESCE(MAX(id), 0) FROM messages) WHERE id = $1', userId);
    await db.run('UPDATE notifications SET read_at = $1 WHERE user_id = $2 AND read_at IS NULL', Date.now(), userId);
  });

  const tickets = (userId) => db.all('SELECT id, body, reply, created_at, replied_at FROM tickets WHERE user_id = $1 ORDER BY id DESC LIMIT 30', userId);
  const allTickets = () => db.all(
    `SELECT t.id, t.body, t.reply, t.created_at, u.username FROM tickets t JOIN users u ON u.id = t.user_id
     ORDER BY (t.reply IS NOT NULL), t.id DESC LIMIT 100`);
  function ask(userId, body) {
    const text = need(body.body, 1000, 'body', 'اكتب سؤالك في أقل من 1000 حرف');
    return db.tx(async () => {
      await db.get('SELECT id FROM users WHERE id = $1 FOR UPDATE', userId);
      const { n } = await db.get('SELECT COUNT(*) AS n FROM tickets WHERE user_id = $1 AND reply IS NULL', userId);
      if (n >= 3) throw new AppError('لديك 3 أسئلة تنتظر الرد. انتظر الإجابة أولًا');
      await db.run('INSERT INTO tickets (user_id, body, created_at) VALUES ($1,$2,$3)', userId, text, Date.now());
    });
  }
  async function reply(id, body) {
    const text = need(body.reply, 1000, 'reply', 'اكتب الرد');
    return db.tx(async () => {
      const row = await db.get('UPDATE tickets SET reply = $1, replied_at = $2 WHERE id = $3 RETURNING id, user_id', text, Date.now(), id);
      if (!row) throw new AppError('السؤال غير موجود', 404);
      await notify(row.user_id, 'رد على سؤالك في الدعم', `رد فريق الدعم على سؤالك: ${text.slice(0, 300)}`, 'support.html');
      return { userId: row.user_id };
    });
  }

  const promos = () => db.all('SELECT code, amount, max_uses, uses, expires_at, active FROM promo_codes ORDER BY created_at DESC LIMIT 100');
  async function createPromo(body) {
    const code = String(body.code ?? '').trim().toUpperCase();
    const points = Number(body.points);
    const maxUses = Number(body.maxUses);
    const days = Number(body.days);
    const whole = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
    if (!/^[A-Z0-9]{4,16}$/.test(code)) throw new AppError('الرمز من 4 إلى 16 حرفًا لاتينيًا أو رقمًا', 400, { field: 'code' });
    if (!whole(points, 1, MAX_GIFT)) throw new AppError(`النقاط من 1 إلى ${MAX_GIFT}`, 400, { field: 'points' });
    if (!whole(maxUses, 1, 100_000)) throw new AppError('عدد الاستعمالات من 1 إلى 100000', 400, { field: 'maxUses' });
    if (!whole(days, 1, 365)) throw new AppError('المدة من 1 إلى 365 يومًا', 400, { field: 'days' });
    const row = await db.get(
      'INSERT INTO promo_codes (code, amount, max_uses, expires_at, created_at) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING code',
      code, points * POINT, maxUses, Date.now() + days * DAY, Date.now());
    if (!row) throw new AppError('هذا الرمز موجود من قبل', 409, { field: 'code' });
  }
  const setPromo = (code, active) => db.run('UPDATE promo_codes SET active = $1 WHERE code = $2', active, code);

  function redeem(userId, input) {
    const code = String(input ?? '').trim().toUpperCase();
    return db.tx(async () => {
      const promo = await db.get('SELECT * FROM promo_codes WHERE code = $1 FOR UPDATE', code);
      if (!promo || !promo.active || promo.expires_at < Date.now() || promo.uses >= promo.max_uses) {
        throw new AppError('الرمز غير صالح أو انتهت مدته', 400, { field: 'code' });
      }
      const first = await db.get('INSERT INTO promo_redemptions (code, user_id, created_at) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING code', code, userId, Date.now());
      if (!first) throw new AppError('استعملت هذا الرمز من قبل', 400, { field: 'code' });
      await db.run('UPDATE promo_codes SET uses = uses + 1 WHERE code = $1', code);
      return { amount: promo.amount, balance: await wallet.move(userId, promo.amount, 'promo', `promo:${code}`) };
    });
  }

  return { load, get, save, messages, notices, notify, postMessage, removeMessage, markRead, tickets, allTickets, ask, reply, promos, createPromo, setPromo, redeem };
}
