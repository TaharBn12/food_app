import crypto from 'node:crypto';

function signBody(body, privateKey) {
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(body);
  signer.end();
  return signer.sign(privateKey, 'base64');
}

export function createHub88({ baseUrl, operatorId, privateKey, publicKey } = {}) {
  const base = (baseUrl || 'https://api.stage.hub88.io').replace(/\/$/, '');
  async function request(path, payload) {
    const body = JSON.stringify(payload ?? {});
    const headers = { 'Content-Type': 'application/json' };
    if (privateKey) headers['X-Hub88-Signature'] = signBody(body, privateKey);
    const response = await fetch(base + path, { method: 'POST', headers, body });
    const text = await response.text();
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
    if (!response.ok) throw new Error(`Hub88 ${response.status}: ${text.slice(0, 300)}`);
    return data;
  }
  function verify(rawBody, signature) {
    if (!publicKey || !signature) return false;
    try {
      const verifier = crypto.createVerify('RSA-SHA256');
      verifier.update(rawBody);
      verifier.end();
      return verifier.verify(publicKey, signature, 'base64');
    } catch {
      return false;
    }
  }
  return {
    configured: Boolean(operatorId && privateKey && publicKey),
    baseUrl: base,
    verify,
    async listGames(filters = {}) {
      if (!operatorId) throw new Error('Hub88 operator id is not configured');
      return request('/operator/generic/v2/game/list', { operator_id: Number(operatorId), ...filters });
    },
    async launchGame({ user, gameCode, platform = 'GPL_DESKTOP', lobbyUrl, lang = 'en', gameCurrency, currency, country = 'DZ', token, demo = false }) {
      if (!operatorId) throw new Error('Hub88 operator id is not configured');
      // Demo mode: Hub88 needs currency "XXX"; user and token are left out.
      const payload = demo
        ? { game_code: gameCode, platform, lobby_url: lobbyUrl, lang, operator_id: Number(operatorId), game_currency: 'XXX', currency: 'XXX', country }
        : { user: String(user), game_code: gameCode, platform, lobby_url: lobbyUrl, lang, operator_id: Number(operatorId), game_currency: gameCurrency || currency, currency, country, token };
      return request('/operator/generic/v2/game/url', payload);
    },
  };
}