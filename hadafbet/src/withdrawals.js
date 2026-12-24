import { AppError } from './errors.js';
import { withdrawalRules } from './config.js';
import { WITHDRAW_METHODS } from './shared/deposits.js';

const PAGE = 50;

export function createWithdrawals(db, wallet) {
  async function create(userId, body) {
    const method = String(body?.method ?? '').trim();
    if (!WITHDRAW_METHODS.includes(method)) throw new AppError('طريقة سحب غير معروفة', 400, { field: 'method' });
    const unit = Number(body?.amount);
    const amount = Math.round(unit * 100);
    if (!Number.isFinite(unit) || unit <= 0) throw new AppError('اكتب مبلغًا صحيحًا', 400, { field: 'amount' });
    if (amount < withdrawalRules.min) throw new AppError(`أقل مبلغ للسحب ${withdrawalRules.min / 100} د.ج`, 400, { field: 'amount' });
    if (amount > withdrawalRules.max) throw new AppError(`أعلى مبلغ للسحب ${withdrawalRules.max / 100} د.ج`, 400, { field: 'amount' });
    const account = String(body?.account ?? '').trim().slice(0, 80);
    if (account.length < 6) throw new AppError('اكتب رقم الحساب أو المحفظة', 400, { field: 'account' });
    return db.tx(async () => {
      await db.get('SELECT id FROM users WHERE id = $1 FOR UPDATE', userId);
      const pending = await db.get("SELECT COUNT(*) AS n FROM withdrawals WHERE user_id = $1 AND status = 'pending'", userId);
      if (Number(pending.n) >= withdrawalRules.maxPending) throw new AppError('لديك طلبات سحب قيد المراجعة. انتظر قرارها أولًا', 409, { field: 'amount' });
      const row = await db.get('SELECT balance FROM users WHERE id = $1', userId);
      if (!row || row.balance < amount) throw new AppError('رصيدك الرئيسي غير كافٍ لهذا السحب', 400, { field: 'amount' });
      const created = await db.get(
        'INSERT INTO withdrawals (user_id, amount, method, account, created_at) VALUES ($1, $2, $3, $4, $5) RETURNING id',
        userId, amount, method, account, Date.now(),
      );
      const balance = await wallet.move(userId, -amount, 'withdrawal', `withdrawal:${created.id}`);
      return { id: created.id, balance };
    });
  }

  const mine = (userId) => db.all(
    'SELECT id, amount, method, account, status, review_note, created_at, reviewed_at, reviewed_by FROM withdrawals WHERE user_id = $1 ORDER BY id DESC LIMIT 50',
    userId,
  );

  async function all({ status = '', q = '', oldest = false } = {}) {
    const where = [];
    const args = [];
    if (status) { where.push('w.status = $' + (args.push(status))); }
    if (q) {
      const like = `%${String(q).toLowerCase()}%`;
      args.push(like, like);
      where.push(`(position(lower($${args.length - 1}) in lower(u.username)) > 0 OR position(lower($${args.length}) in lower(w.account)) > 0)`);
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const order = oldest ? 'ORDER BY w.id ASC' : 'ORDER BY w.id DESC';
    const rows = await db.all(
      `SELECT w.id, w.user_id, u.username, w.amount, w.method, w.account, w.status, w.review_note,
              w.created_at, w.reviewed_at, w.reviewed_by
       FROM withdrawals w JOIN users u ON u.id = w.user_id ${clause} ${order} LIMIT ${PAGE + 1}`,
      ...args,
    );
    return rows.slice(0, PAGE);
  }

    function review(id, approve, note, adminName) {
    const reason = String(note ?? '').trim().slice(0, 500);
    if (!approve && !reason) throw new AppError('اكتب سبب الرفض', 400);
    return db.tx(async () => {
      const row = await db.get('SELECT * FROM withdrawals WHERE id = $1 FOR UPDATE', id);
      if (!row) throw new AppError('طلب السحب غير موجود', 404);
      if (row.status === 'paid') throw new AppError('تم دفع هذا الطلب', 409);
      if (row.status === 'rejected') throw new AppError('تمت مراجعة هذا الطلب مسبقًا', 409);
      if (row.status === 'approved' && approve) throw new AppError('تم قبول هذا الطلب مسبقًا', 409);
      await db.run(
        'UPDATE withdrawals SET status = $1, review_note = $2, reviewed_at = $3, reviewed_by = $4 WHERE id = $5',
        approve ? 'approved' : 'rejected', reason, Date.now(), adminName, id,
      );
      if (!approve) await wallet.move(row.user_id, row.amount, 'withdrawal_refund', `withdrawal:${id}:refund`);
      const body = approve
        ? `قُبل طلب السحب رقم ${id}: ${row.amount / 100} د.ج. سيُدفع قريبًا.`
        : `رُفض طلب السحب رقم ${id}. السبب: ${reason}. أُعيد المبلغ إلى رصيدك.`;
      await db.run(
        'INSERT INTO notifications (user_id, title, body, link, created_at) VALUES ($1,$2,$3,$4,$5)',
        row.user_id, `طلب السحب رقم ${id}`, body, 'wallet.html', Date.now(),
      );
      return { userId: row.user_id, amount: row.amount };
    });
  }

  function pay(id, adminName) {
    return db.tx(async () => {
      const row = await db.get('SELECT * FROM withdrawals WHERE id = $1 FOR UPDATE', id);
      if (!row) throw new AppError('طلب السحب غير موجود', 404);
      if (row.status !== 'approved') throw new AppError('يجب قبول الطلب قبل دفعه', 409);
      await db.run(
        'UPDATE withdrawals SET status = $1, reviewed_at = $2, reviewed_by = $3 WHERE id = $4',
        'paid', Date.now(), adminName, id,
      );
      const body = `دُفع طلب السحب رقم ${id}: ${row.amount / 100} د.ج. تحقق من حسابك.`;
      await db.run(
        'INSERT INTO notifications (user_id, title, body, link, created_at) VALUES ($1,$2,$3,$4,$5)',
        row.user_id, `طلب السحب رقم ${id}`, body, 'wallet.html', Date.now(),
      );
      return { userId: row.user_id, amount: row.amount };
    });
  }

  return { create, mine, all, review, pay, WITHDRAW_METHODS };
}
