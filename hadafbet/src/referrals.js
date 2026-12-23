import { createHash, randomInt } from 'node:crypto';
import { AppError } from './errors.js';
import { referralRules as R } from './config.js';

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const DAY = 86_400_000;

export function createReferrals(db, wallet) {
  const byCode = (code) =>
    typeof code === 'string' && code ? db.get('SELECT id, username FROM users WHERE referral_code = ?', code.trim()) : undefined;

  const qualifiedCount = (userId) =>
    db.get("SELECT COUNT(*) AS n FROM users WHERE referred_by = ? AND referral_status = 'qualified'", userId).n;

  const tierFor = (count) => R.tiers.findLast((tier) => count >= tier.from);

  function newCode() {
    for (;;) {
      const code = Array.from({ length: 7 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
      if (!byCode(code)) return code;
    }
  }

  function trackClick(code, ip) {
    const owner = byCode(code);
    if (!owner) return false;
    const day = new Date().toISOString().slice(0, 10);
    const visitor = createHash('sha256').update(`${day}|${ip}`).digest('hex').slice(0, 24);
    db.run('INSERT OR IGNORE INTO referral_clicks (user_id, visitor, day) VALUES (?,?,?)', owner.id, visitor, day);
    return true;
  }

  /** Links a freshly created user to a referrer. Must run in the signup transaction. */
  function attach(userId, referrerId, ip) {
    const sameIp = db.get(
      'SELECT COUNT(*) AS n FROM users WHERE referred_by = ? AND signup_ip = ? AND created_at > ?',
      referrerId, ip, Date.now() - DAY,
    ).n;
    const status = sameIp >= R.maxSignupsPerIp ? 'review' : 'pending';
    db.run('UPDATE users SET referred_by = ?, referral_status = ? WHERE id = ?', referrerId, status, userId);
    if (status === 'pending') wallet.move(userId, R.inviteeBonus, 'invitee_bonus');
    return status;
  }

  function credit(userId, sourceUserId, level, kind, sourceId, amount) {
    if (amount <= 0) return;
    db.run(
      'INSERT OR IGNORE INTO commissions (user_id, source_user_id, level, kind, source_id, amount, created_at) VALUES (?,?,?,?,?,?,?)',
      userId, sourceUserId, level, kind, String(sourceId), amount, Date.now(),
    );
  }

  /**
   * Called once per settled bet or game round. Pays the three-level commission
   * and promotes the player's own referral to "qualified" when due.
   * The UNIQUE(user, kind, source) constraint makes repeats harmless.
   */
  function onWager(playerId, stake, kind, sourceId) {
    db.tx(() => {
      db.run('UPDATE users SET wagered = wagered + ? WHERE id = ?', stake, playerId);
      const player = db.get('SELECT id, wagered, referred_by, referral_status FROM users WHERE id = ?', playerId);

      if (player.referral_status === 'pending' && player.wagered >= R.qualifyWager) {
        db.run("UPDATE users SET referral_status = 'qualified' WHERE id = ?", playerId);
        credit(player.referred_by, playerId, 1, 'signup', playerId, R.referrerBonus);
        const tier = tierFor(qualifiedCount(player.referred_by));
        credit(player.referred_by, null, 1, 'tier', tier.key, tier.reward);
      }

      let current = player;
      for (let level = 1; level <= 3; level++) {
        if (!current.referred_by || current.referral_status === 'review') break;
        const rate = level === 1 ? tierFor(qualifiedCount(current.referred_by)).rate : level === 2 ? R.level2 : R.level3;
        credit(current.referred_by, playerId, level, kind, sourceId, Math.floor((stake * rate) / 10_000));
        current = db.get('SELECT id, referred_by, referral_status FROM users WHERE id = ?', current.referred_by);
      }
    });
  }

  function claim(userId) {
    return db.tx(() => {
      const { total } = db.get('SELECT COALESCE(SUM(amount), 0) AS total FROM commissions WHERE user_id = ? AND claimed_at IS NULL', userId);
      if (total < R.minClaim) throw new AppError(`الحد الأدنى للتحويل ${R.minClaim / 100} نقطة`);
      db.run('UPDATE commissions SET claimed_at = ? WHERE user_id = ? AND claimed_at IS NULL', Date.now(), userId);
      return { amount: total, balance: wallet.move(userId, total, 'referral_claim') };
    });
  }

  function customizeCode(userId, input) {
    const code = String(input ?? '').trim().toUpperCase();
    if (!/^[A-Z0-9]{4,12}$/.test(code)) throw new AppError('الرمز من 4 إلى 12 حرفًا لاتينيًا أو رقمًا');
    return db.tx(() => {
      const user = db.get('SELECT code_customized FROM users WHERE id = ?', userId);
      if (user.code_customized) throw new AppError('يمكن تخصيص الرمز مرة واحدة فقط');
      const owner = byCode(code);
      if (owner && owner.id !== userId) throw new AppError('هذا الرمز محجوز، جرّب رمزًا آخر', 409);
      db.run('UPDATE users SET referral_code = ?, code_customized = 1 WHERE id = ?', code, userId);
      return code;
    });
  }

  const mask = (name) => `${name.slice(0, 2)}***${name.slice(-1)}`;

  function dashboard(userId) {
    const me = db.get('SELECT referral_code, code_customized FROM users WHERE id = ?', userId);
    const qualified = qualifiedCount(userId);
    const tier = tierFor(qualified);
    const next = R.tiers[R.tiers.indexOf(tier) + 1] ?? null;
    const money = db.get(
      `SELECT COALESCE(SUM(amount), 0) AS total,
              COALESCE(SUM(CASE WHEN claimed_at IS NULL THEN amount END), 0) AS available
       FROM commissions WHERE user_id = ?`, userId);

    const levels = db.all(
      `WITH RECURSIVE tree(id, level) AS (
         SELECT id, 1 FROM users WHERE referred_by = ?1 AND referral_status != 'review'
         UNION ALL
         SELECT u.id, t.level + 1 FROM users u JOIN tree t ON u.referred_by = t.id
         WHERE t.level < 3 AND u.referral_status != 'review'
       )
       SELECT level, COUNT(*) AS members FROM tree GROUP BY level`, userId);
    const earned = db.all(
      "SELECT level, SUM(amount) AS amount FROM commissions WHERE user_id = ? AND kind IN ('bet','game') GROUP BY level", userId);
    const rates = { 1: tier.rate, 2: R.level2, 3: R.level3 };

    const members = db.all(
      `SELECT u.username, u.created_at, u.wagered, u.referral_status AS status,
              COALESCE((SELECT SUM(amount) FROM commissions c WHERE c.user_id = ?1 AND c.source_user_id = u.id), 0) AS earned
       FROM users u WHERE u.referred_by = ?1 ORDER BY u.id DESC LIMIT 100`, userId);

    const recent = db.all(
      `SELECT c.kind, c.level, c.amount, c.created_at, c.claimed_at IS NOT NULL AS claimed, u.username
       FROM commissions c LEFT JOIN users u ON u.id = c.source_user_id
       WHERE c.user_id = ? ORDER BY c.id DESC LIMIT 25`, userId);

    const leaders = db.all(
      `SELECT r.id, r.username, COUNT(*) AS count FROM users u JOIN users r ON r.id = u.referred_by
       WHERE u.referral_status = 'qualified' GROUP BY r.id ORDER BY count DESC, r.id LIMIT 10`);

    return {
      code: me.referral_code,
      canCustomize: !me.code_customized,
      clicks: db.get('SELECT COUNT(*) AS n FROM referral_clicks WHERE user_id = ?', userId).n,
      signups: db.get('SELECT COUNT(*) AS n FROM users WHERE referred_by = ?', userId).n,
      qualified,
      tier, next, tiers: R.tiers,
      total: money.total,
      available: money.available,
      levels: [1, 2, 3].map((level) => ({
        level,
        rate: rates[level],
        members: levels.find((l) => l.level === level)?.members ?? 0,
        earned: earned.find((l) => l.level === level)?.amount ?? 0,
      })),
      // Only direct referrals are named; deeper levels stay masked.
      members,
      recent: recent.map((row) => ({ ...row, username: row.username && row.level > 1 ? mask(row.username) : row.username })),
      leaders: leaders.map((l) => ({ name: l.id === userId ? l.username : mask(l.username), count: l.count, me: l.id === userId })),
      rules: { inviteeBonus: R.inviteeBonus, referrerBonus: R.referrerBonus, qualifyWager: R.qualifyWager, minClaim: R.minClaim },
    };
  }

  return { byCode, newCode, trackClick, attach, onWager, claim, customizeCode, dashboard };
}
