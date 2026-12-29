import { createHash } from 'node:crypto';
import { AppError } from './errors.js';
import { CURRENCIES, depositCredit, methodSpec } from './shared/deposits.js';
import { bonusRules } from './config.js';

const MAX_RECEIPT = 7_200_000; // characters of the picture's data URL (about 5 MB)
const MAX_PENDING = 5;
const TXID_USED = 'هذا المعرّف مستعمل من قبل. لكل عملية تحويل معرّف واحد يُستعمل مرة واحدة فقط';
const RECEIPT_USED = 'صورة الوصل مستعملة في طلب آخر. أرسل صورة الوصل الخاصة بهذه العملية';
// The image bytes only, so the same picture is recognized whatever its label is.
const hashOf = (receipt) => createHash('sha256').update(receipt.slice(receipt.indexOf(',') + 1)).digest('hex');

/** Deposit requests: the player sends a receipt, the admin checks it and adds the money. */
export function createDeposits(db, wallet, receipts) {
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
    const hash = hashOf(receipt);
    const usedTxid = () => db.get('SELECT 1 FROM deposits WHERE txid = $1', txid);
    const usedReceipt = () => db.get('SELECT 1 FROM deposits WHERE receipt_hash = $1', hash);
    return db.tx(async () => {
      await db.get('SELECT id FROM users WHERE id = $1 FOR UPDATE', userId);
      const { n } = await db.get("SELECT COUNT(*) AS n FROM deposits WHERE user_id = $1 AND status = 'pending'", userId);
      if (n >= MAX_PENDING) throw new AppError(`لديك ${MAX_PENDING} طلبات تنتظر المراجعة. انتظر رد الإدارة`, 400);
      if (await usedTxid()) throw new AppError(TXID_USED, 409, { field: 'txid' });
      if (await usedReceipt()) throw new AppError(RECEIPT_USED, 409, { field: 'receipt' });
      const stored = await receipts.put(receipt, hash);
      const row = await db.get(
        `INSERT INTO deposits (user_id, method, amount, currency, rip, txid, receipt, receipt_hash, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING RETURNING id`,
        userId, spec.name, amount, spec.currency, rip, txid, stored, hash, Date.now());
      if (!row) {
        if (await usedTxid()) throw new AppError(TXID_USED, 409, { field: 'txid' });
        if (await usedReceipt()) throw new AppError(RECEIPT_USED, 409, { field: 'receipt' });
        throw new AppError(TXID_USED, 409, { field: 'txid' });
      }
      return { id: row.id };
    });
  }

  const mine = (userId) => db.all(
    `SELECT id, method, amount, currency, status, points, bonus, review_note, created_at, reviewed_at
     FROM deposits WHERE user_id = $1 ORDER BY id DESC LIMIT 20`, userId);

  async function all({ status = '', q = '', oldest = false } = {}) {
    const cleanStatus = ['pending', 'approved', 'rejected'].includes(status) ? status : '';
    const search = String(q ?? '').trim().slice(0, 100);
    return db.all(
      `SELECT d.id, d.user_id, u.username, d.method, d.amount, d.currency, d.rip, d.txid, d.status, d.points, d.bonus,
              d.created_at, d.reviewed_at, d.reviewed_by, d.review_note
       FROM deposits d JOIN users u ON u.id = d.user_id
       WHERE ($1 = '' OR d.status = $1)
         AND ($2 = '' OR position(lower($2) in lower(u.username)) > 0
           OR position(lower($2) in lower(d.txid)) > 0
           OR position(lower($2) in lower(d.rip)) > 0
           OR position(lower($2) in lower(d.method)) > 0)
       ORDER BY (d.status != 'pending'), d.id ${oldest ? 'ASC' : 'DESC'} LIMIT 100`,
      cleanStatus, search);
  }

  async function receipt(id) {
    const row = await db.get('SELECT receipt FROM deposits WHERE id = $1', id);
    if (!row) throw new AppError('الطلب غير موجود', 404);
    return receipts.get(row.receipt);
  }

  function review(id, approve, note, adminName) {
    const reason = String(note ?? '').trim().slice(0, 300);
    if (!approve && !reason) throw new AppError('اكتب سبب الرفض ليظهر للاعب', 400, { field: 'note' });
    return db.tx(async () => {
      const row = await db.get('SELECT * FROM deposits WHERE id = $1 FOR UPDATE', id);
      if (!row) throw new AppError('الطلب غير موجود', 404);
      if (row.status !== 'pending') throw new AppError('رُوجع هذا الطلب من قبل', 409);
      const credit = approve ? depositCredit(row.amount, row.currency) : 0;
      let bonus = 0;
      if (approve) {
        const { n } = await db.get("SELECT COUNT(*) AS n FROM deposits WHERE user_id = $1 AND status = 'approved' AND id != $2", row.user_id, id);
        if (n === 0) bonus = Math.round(credit * bonusRules.firstDepositRate / 100);
      }
      await db.run(
        'UPDATE deposits SET status = $1, points = $2, bonus = $3, reviewed_at = $4, reviewed_by = $5, review_note = $6 WHERE id = $7',
        approve ? 'approved' : 'rejected', credit, bonus, Date.now(), String(adminName ?? '').slice(0, 60), reason, id);
      if (approve) {
        await wallet.move(row.user_id, credit, 'deposit', `deposit:${id}`);
        if (bonus) await wallet.move(row.user_id, bonus, 'deposit_bonus', `deposit:${id}:bonus`, 'bonus');
      }
      const body = approve
        ? `قُبل طلب الإيداع رقم ${id} وأُضيف ${credit / 100} د.ج إلى رصيدك${bonus ? `، وأُضيفت مكافأة أول إيداع ${bonus / 100} د.ج إلى حساب المكافأة` : ''}.`
        : `رُفض طلب الإيداع رقم ${id}. السبب: ${reason}`;
      await db.run(
        'INSERT INTO notifications (user_id, title, body, link, created_at) VALUES ($1,$2,$3,$4,$5)',
        row.user_id, `طلب الإيداع رقم ${id}`, body, 'deposit.html', Date.now());
      return { points: credit, bonus, userId: row.user_id };
    });
  }

  return { create, mine, all, receipt, review };
}
