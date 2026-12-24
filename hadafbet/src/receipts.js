import { AppError } from './errors.js';

const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/bmp': 'bmp', 'image/heic': 'heic', 'image/heif': 'heif', 'image/avif': 'avif' };
const PREFIX = 'supabase:';

/**
 * Keeps deposit receipts in Supabase Storage when it is configured, so the
 * database holds only a short reference. Without settings it keeps the data URL.
 */
export function createReceipts({ url = '', key = '', bucket = 'receipts', fetchImpl = fetch } = {}) {
  const enabled = Boolean(url && key);
  const headers = () => ({ apikey: key, Authorization: `Bearer ${key}` });

  async function put(dataUrl, hash) {
    if (!enabled) return dataUrl;
    const parsed = /^data:(image\/[\w.+-]+);base64,(.+)$/i.exec(dataUrl);
    if (!parsed) throw new AppError('صورة الوصل غير صالحة', 400, { field: 'receipt' });
    const type = parsed[1].toLowerCase();
    const bytes = Buffer.from(parsed[2], 'base64');
    const name = `${hash}.${EXT[type] ?? 'img'}`;
    let response;
    try {
      response = await fetchImpl(`${url}/storage/v1/object/${bucket}/${name}`, {
        method: 'POST',
        headers: { ...headers(), 'Content-Type': type, 'x-upsert': 'true', 'cache-control': 'no-store' },
        body: bytes,
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new AppError('تعذر حفظ صورة الوصل. أعد المحاولة', 502, { field: 'receipt' });
    }
    if (!response.ok) throw new AppError('تعذر حفظ صورة الوصل. أعد المحاولة', 502, { field: 'receipt' });
    return `${PREFIX}${name}`;
  }

  async function get(value) {
    if (!value?.startsWith(PREFIX)) return value;
    if (!enabled) throw new AppError('تخزين صور الوصول غير مهيأ', 503);
    const name = value.slice(PREFIX.length);
    let response;
    try {
      response = await fetchImpl(`${url}/storage/v1/object/authenticated/${bucket}/${name}`, {
        headers: headers(),
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new AppError('تعذر تحميل صورة الوصل', 502);
    }
    if (!response.ok) throw new AppError('صورة الوصل غير موجودة', 404);
    const type = (response.headers?.get?.('content-type') ?? 'image/jpeg').split(';')[0];
    const bytes = Buffer.from(await response.arrayBuffer());
    return `data:${type};base64,${bytes.toString('base64')}`;
  }

  return { enabled, put, get };
}
