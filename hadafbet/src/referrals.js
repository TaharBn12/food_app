import { createHash, randomInt } from 'node:crypto';
import { AppError } from './errors.js';
import { referralRules as R } from './config.js';

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const DAY = 86_400_000;

export function createReferrals(db, wallet, mail) {
  const byCode = (code) =>
    typeof code === 'string' && code ? db.get('SELECT id, username FROM users WHERE lower(referral_code) = lower($1)', code.trim()) : undefined;

  const qualifiedCount = async (userId) =>
    (await db.get("SELECT COUNT(*) AS n FROM users WHERE referred_by = $1 AND referral_status = 'qualified'", userId)).n;

  const tierFor = (count) => R.tiers.findLast((tier) => count >= tier.from);

  async function newCode() {
    for (;;) {
      const code = Array.from({ length: 7 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
      if (!(await byCode(code))) return code;
    }
  }

  async function trackClick(code, ip) {
    const owner = await byCode(code);
    if (!owner) return false;
    const day = new Date().toISOString().slice(0, 10);
    const visitor = createHash('sha256').update(`${day}|${ip}`).digest('hex').slice(0, 24);
    await db.run('INSERT INTO referral_clicks (user_id, visitor, day) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', owner.id, visitor, day);
    return true;
  }

  /** Links a freshly created user to a referrer. Must run in the signup transaction. */
  async function attach(userId, referrerId, ip) {
    const { n: sameIp } = await db.get(
      'SELECT COUNT(*) AS n FROM users WHERE referred_by = $1 AND signup_ip = $2 AND created_at > $3',
      referrerId, ip, Date.now() - DAY,
    );
    const status = sameIp >= R.maxSignupsPerIp ? 'review' : 'pending';
    await db.run('UPDATE users SET referred_by = $1, referral_status = $2 WHERE id = $3', referrerId, status, userId);
    if (status === 'pending') await wallet.move(userId, R.inviteeBonus, 'invitee_bonus');
    return status;
  }

  async function credit(userId, sourceUserId, level, kind, sourceId, amount) {
    if (amount <= 0) return;
    await db.run(
      'INSERT INTO commissions (user_id, source_user_id, level, kind, source_id, amount, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING',
      userId, sourceUserId, level, kind, String(sourceId), amount, Date.now(),
    );
  }

  /** Counts a friend who has played enough and, when the site can send mail, confirmed the email. */
  function promote(playerId) {
    return db.tx(async () => {
      const player = await db.get(
        `UPDATE users SET referral_status = 'qualified'
         WHERE id = $1 AND referral_status = 'pending' AND wagered >= $2 AND (verified_at IS NOT NULL OR $3::boolean) RETURNING referred_by`,
        playerId, R.qualifyWager, !mail.enabled);
      if (!player) return;
      await credit(player.referred_by, playerId, 1, 'signup', playerId, R.referrerBonus);
      const tier = tierFor(await qualifiedCount(player.referred_by));
      await credit(player.referred_by, null, 1, 'tier', tier.key, tier.reward);
    });
  }

  /** An admin accepts a held signup, or cuts its link to the referrer. */
  function review(playerId, approve) {
    return db.tx(async () => {
      const player = await db.get(
        `UPDATE users SET referral_status = $1${approve ? '' : ', referred_by = NULL'} WHERE id = $2 AND referral_status = 'review' RETURNING id`,
        approve ? 'pending' : 'none', playerId);
      if (!player) throw new AppError('هذه الإحالة رُوجعت من قبل', 409);
      if (!approve) return;
      await wallet.move(playerId, R.inviteeBonus, 'invitee_bonus');
      await promote(playerId);
    });
  }

  /**
   * Called once per settled bet or game round. Pays the three-level commission
   * and promotes the player's own referral when due.
   * The UNIQUE(user, kind, source) constraint makes repeats harmless.
   */
  function onWager(playerId, stake, kind, sourceId) {
    return db.tx(async () => {
      await db.run('UPDATE users SET wagered = wagered + $1 WHERE id = $2', stake, playerId);
      await promote(playerId);

      let current = await db.get('SELECT id, referred_by, referral_status FROM users WHERE id = $1', playerId);
      for (let level = 1; level <= 3; level++) {
        if (!current.referred_by || current.referral_status === 'review') break;
        const rate = level === 1 ? tierFor(await qualifiedCount(current.referred_by)).rate : level === 2 ? R.level2 : R.level3;
        await credit(current.referred_by, playerId, level, kind, sourceId, Math.floor((stake * rate) / 10_000));
        current = await db.get('SELECT id, referred_by, referral_status FROM users WHERE id = $1', current.referred_by);
      }
    });
  }

  async function claim(userId) {
    return db.tx(async () => {
      const { verified_at: verified } = await db.get('SELECT verified_at FROM users WHERE id = $1', userId);
      if (mail.enabled && !verified) throw new AppError('أكّد بريدك من صفحة «حسابي» أولًا');
      const { total } = await db.get(
        `WITH taken AS (UPDATE commissions SET claimed_at = $1 WHERE user_id = $2 AND claimed_at IS NULL RETURNING amount)
         SELECT COALESCE(SUM(amount), 0) AS total FROM taken`, Date.now(), userId);
      if (total < R.minClaim) throw new AppError(`الحد الأدنى للتحويل ${R.minClaim / 100} نقطة`); // rolls the claim back
      return { amount: total, balance: await wallet.move(userId, total, 'referral_claim') };
    });
  }

  async function customizeCode(userId, input) {
    const code = String(input ?? '').trim().toUpperCase();
    if (!/^[A-Z0-9]{4,12}$/.test(code)) throw new AppError('الرمز من 4 إلى 12 حرفًا لاتينيًا أو رقمًا');
    return db.tx(async () => {
      const user = await db.get('SELECT code_customized FROM users WHERE id = $1 FOR UPDATE', userId);
      if (user.code_customized) throw new AppError('يمكن تخصيص الرمز مرة واحدة فقط');
      const owner = await byCode(code);
      if (owner && owner.id !== userId) throw new AppError('هذا الرمز محجوز، جرّب رمزًا آخر', 409);
      await db.run('UPDATE users SET referral_code = $1, code_customized = 1 WHERE id = $2', code, userId);
      return code;
    });
  }

  const mask = (name) => `${name.slice(0, 2)}***${name.slice(-1)}`;

  async function dashboard(userId) {
    const me = await db.get('SELECT referral_code, code_customized FROM users WHERE id = $1', userId);
    const qualified = await qualifiedCount(userId);
    const tier = tierFor(qualified);
    const next = R.tiers[R.tiers.indexOf(tier) + 1] ?? null;
    const money = await db.get(
      `SELECT COALESCE(SUM(amount), 0) AS total,
              COALESCE(SUM(CASE WHEN claimed_at IS NULL THEN amount END), 0) AS available
       FROM commissions WHERE user_id = $1`, userId);

    const levels = await db.all(
      `WITH RECURSIVE tree(id, level) AS (
         SELECT id, 1 FROM users WHERE referred_by = $1 AND referral_status != 'review'
         UNION ALL
         SELECT u.id, t.level + 1 FROM users u JOIN tree t ON u.referred_by = t.id
         WHERE t.level < 3 AND u.referral_status != 'review'
       )
       SELECT level, COUNT(*) AS members FROM tree GROUP BY level`, userId);
    const earned = await db.all(
      "SELECT level, SUM(amount) AS amount FROM commissions WHERE user_id = $1 AND kind IN ('bet','game') GROUP BY level", userId);
    const rates = { 1: tier.rate, 2: R.level2, 3: R.level3 };

    const members = await db.all(
      `SELECT u.username, u.created_at, u.wagered, u.referral_status AS status,
              COALESCE((SELECT SUM(amount) FROM commissions c WHERE c.user_id = $1 AND c.source_user_id = u.id), 0) AS earned
       FROM users u WHERE u.referred_by = $1 ORDER BY u.id DESC LIMIT 100`, userId);

    const recent = await db.all(
      `SELECT c.kind, c.level, c.amount, c.created_at, c.claimed_at IS NOT NULL AS claimed, u.username
       FROM commissions c LEFT JOIN users u ON u.id = c.source_user_id
       WHERE c.user_id = $1 ORDER BY c.id DESC LIMIT 25`, userId);

    const leaders = await db.all(
      `SELECT r.id, r.username, COUNT(*) AS count FROM users u JOIN users r ON r.id = u.referred_by
       WHERE u.referral_status = 'qualified' GROUP BY r.id ORDER BY count DESC, r.id LIMIT 10`);

    return {
      code: me.referral_code,
      canCustomize: !me.code_customized,
      clicks: (await db.get('SELECT COUNT(*) AS n FROM referral_clicks WHERE user_id = $1', userId)).n,
      signups: (await db.get('SELECT COUNT(*) AS n FROM users WHERE referred_by = $1', userId)).n,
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
      rules: { inviteeBonus: R.inviteeBonus, referrerBonus: R.referrerBonus, qualifyWager: R.qualifyWager, minClaim: R.minClaim, confirmEmail: mail.enabled },
    };
  }

  return { byCode, newCode, trackClick, attach, promote, review, onWager, claim, customizeCode, dashboard };
}
