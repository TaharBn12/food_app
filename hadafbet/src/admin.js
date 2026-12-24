import { AppError } from './errors.js';
import { config } from './config.js';

const DAY = 86_400_000;
const PAGE = 50;

export function createAdmin(db, referrals, mail) {
  async function overview() {
    const counts = await db.get(
      `SELECT (SELECT COUNT(*) FROM users) AS users,
              (SELECT COUNT(*) FROM users WHERE created_at > $1) AS today,
              (SELECT COUNT(*) FROM users WHERE verified_at IS NOT NULL) AS verified,
              (SELECT COUNT(*) FROM users WHERE blocked_at IS NOT NULL) AS blocked,
              (SELECT COALESCE(SUM(balance), 0) FROM users) AS points,
              (SELECT COUNT(*) FROM bets) AS bets,
              (SELECT COUNT(*) FROM bets WHERE status = 'open') AS "openBets",
              (SELECT COUNT(*) FROM deposits WHERE status = 'pending') AS "pendingDeposits",
              (SELECT COUNT(*) FROM withdrawals WHERE status = 'pending') AS "pendingWithdrawals"`, Date.now() - DAY);
    const held = await db.all(
      `SELECT u.id, u.username, u.email, u.created_at, u.wagered, u.verified_at IS NOT NULL AS verified, r.username AS referrer,
              (SELECT COUNT(*) FROM users x WHERE x.referred_by = u.referred_by AND x.signup_ip = u.signup_ip) AS "sameIp"
       FROM users u JOIN users r ON r.id = u.referred_by WHERE u.referral_status = 'review' ORDER BY u.id LIMIT 200`);
    return { counts, held, mail: { enabled: mail.enabled, lastError: mail.lastError } };
  }

  async function users(search, page) {
    const rows = await db.all(
      `SELECT u.id, u.username, u.email, u.balance, u.wagered, u.created_at, u.verified_at IS NOT NULL AS verified,
              u.blocked_at IS NOT NULL AS blocked, r.username AS referrer,
              (SELECT COUNT(*) FROM bets b WHERE b.user_id = u.id) AS bets
       FROM users u LEFT JOIN users r ON r.id = u.referred_by
       WHERE position(lower($1) in lower(u.username)) > 0 OR position(lower($1) in lower(u.email)) > 0
       ORDER BY u.id DESC LIMIT $2 OFFSET $3`, search, PAGE + 1, page * PAGE);
    return { users: rows.slice(0, PAGE).map((u) => ({ ...u, admin: config.admins.includes(u.username.toLowerCase()) })), more: rows.length > PAGE };
  }

  function setBlocked(userId, blocked) {
    return db.tx(async () => {
      const user = await db.get('SELECT username FROM users WHERE id = $1', userId);
      if (!user) throw new AppError('المستخدم غير موجود', 404);
      if (config.admins.includes(user.username.toLowerCase())) throw new AppError('لا يمكن إيقاف حساب مدير');
      await db.run('UPDATE users SET blocked_at = $1 WHERE id = $2', blocked ? Date.now() : null, userId);
      if (blocked) await db.run('DELETE FROM sessions WHERE user_id = $1', userId);
    });
  }

  return { overview, users, setBlocked, review: referrals.review };
}
