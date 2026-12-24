import { AppError } from './errors.js';
import { CURRENCIES, depositPoints, methodSpec } from './shared/deposits.js';

const MAX_RECEIPT = 7_200_000; // characters of the picture's data URL (about 5 MB)
const MAX_PENDING = 5;

/** Deposit requests: the player sends a receipt, the admin checks it and adds the points. */
export function createDeposits(db, wallet) {
  async function create(userId, body) {
    const spec = methodSpec(String(body.method ?? '').trim());
    if (!spec) throw new AppError('طريقة الدفع غير معروفة', 400, { field: 'method' });
    const currency = CURRENCIES[spec.currency];
    const unit = Number(body.amount);
    const amount = Math.round(unit * 100);
    if (!Number.isFinite(unit) || amount < currency.min * 100 || amount > currency.max * 100) {
      throw new AppError(`المبلغ بين ${currency.min} و${currency.max} ${currency.label}`, 400, { field: 'amount' });
    }
    const rip = String(body.rip ?? '').trim();
    if (!/^\d{20}$/.test(rip)) throw new AppError('رقم RIP يتكون من 20 رقمًا', 400, { field: 'rip' });
    const txid = String(body.txid ?? '').trim();
    if (!/^\d{12}$/.test(txid)) throw new AppError('معرّف المعاملة يتكون من 12 رقمًا', 400, { field: 'txid' });
    const receipt = String(body.receipt ?? '');
    if (!receipt) throw new AppError('أضف صورة الوصل', 400, { field: 'receipt' });
    if (receipt.length > MAX_RECEIPT) throw new AppError('صورة الوصل كبيرة جدًا. الحد 5 ميغابايت', 400, { field: 'receipt' });
    if (!/^data:image\/(png|jpe?g|webp|gif|bmp|heic|heif|avif);base64,[A-Za-z0-9+/]+={0,2}$/i.test(receipt)) {
      throw new AppError('صورة الوصل غير صالحة', 400, { field: 'receipt' });
    }
    return db.tx(async () => {
      await db.get('SELECT id FROM users WHERE id = $1 FOR UPDATE', userId);
      const { n } = await db.get("SELECT COUNT(*) AS n FROM deposits WHERE user_id = $1 AND status = 'pending'", userId);
      if (n >= MAX_PENDING) throw new AppError(`لديك ${MAX_PENDING} طلبات تنتظر المراجعة. انتظر رد الإدارة`, 400);
      const row = await db.get(
        `INSERT INTO deposits (user_id, method, amount, currency, rip, txid, receipt, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (txid) DO NOTHING RETURNING id`,
        userId, spec.name, amount, spec.currency, rip, txid, receipt, Date.now());
      if (!row) throw new AppError('هذا المعرّف مستعمل من قبل. لكل عملية تحويل معرّف واحد يُستعمل مرة واحدة فقط', 409, { field: 'txid' });
      return { id: row.id };
    });
  }

  const mine = (userId) => db.all(
    `SELECT id, method, amount, currency, status, points, created_at
     FROM deposits WHERE user_id = $1 ORDER BY id DESC LIMIT 20`, userId);

  const all = () => db.all(
    `SELECT d.id, d.user_id, u.username, d.method, d.amount, d.currency, d.rip, d.txid, d.status, d.points, d.created_at
     FROM deposits d JOIN users u ON u.id = d.user_id ORDER BY (d.status != 'pending'), d.id DESC LIMIT 100`);

  async function receipt(id) {
    const row = await db.get('SELECT receipt FROM deposits WHERE id = $1', id);
    if (!row) throw new AppError('الطلب غير موجود', 404);
    return row.receipt;
  }

  function review(id, approve) {
    return db.tx(async () => {
      const row = await db.get('SELECT * FROM deposits WHERE id = $1 FOR UPDATE', id);
      if (!row) throw new AppError('الطلب غير موجود', 404);
      if (row.status !== 'pending') throw new AppError('رُوجع هذا الطلب من قبل', 409);
      const points = approve ? depositPoints(row.amount, row.currency) : 0;
      await db.run('UPDATE deposits SET status = $1, points = $2, reviewed_at = $3 WHERE id = $4',
        approve ? 'approved' : 'rejected', points, Date.now(), id);
      if (approve) await wallet.move(row.user_id, points, 'deposit', `deposit:${id}`);
      return { points };
    });
  }

  return { create, mine, all, receipt, review };
}
