import { AppError } from './errors.js';

const CURRENCY = process.env.HUB88_CURRENCY || 'DZD';
const FACTOR = 1000; // 1 DZD hundredth = 1000 Hub88 units

export function createCasino(db, wallet, auth, adapter) {
  async function userFromHub(hubUser) {
    const id = Number(String(hubUser ?? '').replace(/^u-/, ''));
    const user = await auth.userById(id);
    if (!user) throw new AppError('مستخدم غير موجود', 404);
    return user;
  }

  async function findTx(uuid) {
    if (!uuid) return null;
    return db.get('SELECT * FROM casino_transactions WHERE transaction_uuid = $1', uuid);
  }

  async function findRollback(referenceUuid) {
    if (!referenceUuid) return null;
    return db.get("SELECT * FROM casino_transactions WHERE type = 'rollback' AND reference_uuid = $1", referenceUuid);
  }

  async function recordTx(userId, body, type, amountDzd, balanceAfter) {
    await db.run(
      `INSERT INTO casino_transactions
        (user_id, transaction_uuid, type, amount, balance_after, currency, game_code, round, reference_uuid, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      userId, body.transaction_uuid, type, amountDzd, balanceAfter, body.currency || CURRENCY,
      body.game_code ?? null, body.round ?? null, body.reference_transaction_uuid ?? null, Date.now(),
    );
  }

  async function balance(body) {
    const user = await userFromHub(body.user);
    return { user: body.user, status: 'RS_OK', request_uuid: body.request_uuid, balance: Number(user.balance) * FACTOR, currency: CURRENCY };
  }

  async function bet(body) {
    const user = await userFromHub(body.user);
    return db.tx(async () => {
      await db.get('SELECT id FROM users WHERE id = $1 FOR UPDATE', user.id);
      const existing = await findTx(body.transaction_uuid);
      if (existing) {
        const fresh = await auth.userById(user.id);
        return { user: body.user, status: 'RS_OK', request_uuid: body.request_uuid, balance: Number(existing.balance_after ?? fresh.balance) * FACTOR, currency: CURRENCY };
      }
      const amountDzd = Math.round(Number(body.amount || 0) / FACTOR);
      if (amountDzd <= 0) {
        await recordTx(user.id, body, 'bet', 0, user.balance);
        return { user: body.user, status: 'RS_OK', request_uuid: body.request_uuid, balance: Number(user.balance) * FACTOR, currency: CURRENCY };
      }
      let newBalance;
      try {
        newBalance = await wallet.move(user.id, -amountDzd, 'casino_bet', `casino:${body.transaction_uuid}`);
      } catch (error) {
        return { user: body.user, status: 'RS_ERROR_NOT_ENOUGH_MONEY', request_uuid: body.request_uuid, balance: Number(user.balance) * FACTOR, currency: CURRENCY };
      }
      await recordTx(user.id, body, 'bet', -amountDzd, newBalance);
      return { user: body.user, status: 'RS_OK', request_uuid: body.request_uuid, balance: Number(newBalance) * FACTOR, currency: CURRENCY };
    });
  }

  async function win(body) {
    const user = await userFromHub(body.user);
    return db.tx(async () => {
      await db.get('SELECT id FROM users WHERE id = $1 FOR UPDATE', user.id);
      const existing = await findTx(body.transaction_uuid);
      if (existing) {
        const fresh = await auth.userById(user.id);
        return { user: body.user, status: 'RS_OK', request_uuid: body.request_uuid, balance: Number(existing.balance_after ?? fresh.balance) * FACTOR, currency: CURRENCY };
      }
      const amountDzd = Math.round(Number(body.amount || 0) / FACTOR);
      const newBalance = await wallet.move(user.id, amountDzd, 'casino_win', `casino:${body.transaction_uuid}`);
      await recordTx(user.id, body, 'win', amountDzd, newBalance);
      return { user: body.user, status: 'RS_OK', request_uuid: body.request_uuid, balance: Number(newBalance) * FACTOR, currency: CURRENCY };
    });
  }

  async function rollback(body) {
    const user = await userFromHub(body.user);
    return db.tx(async () => {
      await db.get('SELECT id FROM users WHERE id = $1 FOR UPDATE', user.id);
      const existing = await findTx(body.transaction_uuid);
      if (existing) {
        const fresh = await auth.userById(user.id);
        return { user: body.user, status: 'RS_OK', request_uuid: body.request_uuid, balance: Number(existing.balance_after ?? fresh.balance) * FACTOR, currency: CURRENCY };
      }
      const already = await findRollback(body.reference_transaction_uuid);
      if (already) {
        const fresh = await auth.userById(user.id);
        return { user: body.user, status: 'RS_OK', request_uuid: body.request_uuid, balance: Number(already.balance_after ?? fresh.balance) * FACTOR, currency: CURRENCY };
      }
      const original = await findTx(body.reference_transaction_uuid);
      if (!original) {
        return { user: body.user, status: 'RS_OK', request_uuid: body.request_uuid, balance: Number(user.balance) * FACTOR, currency: CURRENCY };
      }
      const reverse = -Number(original.amount || 0);
      const newBalance = await wallet.move(user.id, reverse, 'casino_rollback', `casino:${body.transaction_uuid}`);
      await recordTx(user.id, body, 'rollback', reverse, newBalance);
      return { user: body.user, status: 'RS_OK', request_uuid: body.request_uuid, balance: Number(newBalance) * FACTOR, currency: CURRENCY };
    });
  }

  return {
    adapter,
    balance, bet, win, rollback,
    async listGames(filters) { return adapter.listGames(filters); },
    async launchGame(user, body) {
      const demo = body.demo === true;
      const urlData = await adapter.launchGame({
        ...(demo ? {} : { user: `u-${user.id}`, token: body.token || `u-${user.id}` }),
        gameCode: body.gameCode,
        platform: body.platform || 'GPL_DESKTOP',
        lobbyUrl: body.lobbyUrl || (process.env.HUB88_LOBBY_URL || ''),
        lang: body.lang || 'en',
        currency: body.currency || CURRENCY,
        gameCurrency: body.gameCurrency || CURRENCY,
        country: body.country || 'DZ',
        demo,
      });
      return urlData;
    },
  };
}